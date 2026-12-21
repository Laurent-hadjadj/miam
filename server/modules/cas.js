'use strict';

/**
 * Module CAS du BFF : relais vers les API Actuator du serveur CAS (comptes TOTP, appareils de
 * confiance, sessions SSO). Monté par `createApp` quand le module `cas` est actif (toujours,
 * voir `MIAM_MODULES` dans config.js).
 *
 * Les identifiants HTTP Basic des API Actuator vivent dans la configuration serveur et ne quittent
 * jamais le BFF. Le point d'accès reste `/api` (inchangé depuis la 1.x).
 */
const { ADMIN } = require('../roles');
const { createRateLimiter, rateLimit } = require('../rate-limit');
const logger = require('../logger');

/**
 * Prépare l'entrée d'audit d'une requête DELETE, sans l'écrire : elle n'est
 * journalisée que si les API actuator répondent un succès (voir `proxyRes`), sans quoi
 * une suppression qui échoue côté CAS apparaîtrait à tort comme réussie.
 * `principal` est passé en query string par Angular pour les sessions SSO (le
 * TGT seul ne permet pas de retrouver la cible), alors que le recordKey d'un
 * appareil de confiance commence par `<principal>@...`.
 *
 * Actions préparées : `DELETE_TOTP_ACCOUNT` (un compte, ou tous si aucune cible),
 * `REVOKE_TRUSTED_DEVICE`, `REVOKE_SSO_SESSION`. Une ressource inconnue n'est pas journalisée.
 * L'acteur est toujours l'utilisateur de la session, jamais une valeur fournie par le client.
 *
 * @param {import('express').Request} req requête DELETE du relais (`req.path` relatif à `/api`)
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function prepareApiDeleteAudit(req, res, next) {
  if (req.method !== 'DELETE') {
    return next();
  }
  const actor = req.session.username;
  const [, resource, rawTarget] = req.path.split('/');

  let target = null;
  try {
    target = rawTarget ? decodeURIComponent(rawTarget) : null;
  } catch {
    // Chemin mal encodé : on ne bloque pas la requête, on ne journalise
    // simplement pas proprement sa cible.
    target = rawTarget || null;
  }

  if (resource === 'gauthCredentialRepository') {
    req._pendingAudit = target
      ? { actor, action: 'DELETE_TOTP_ACCOUNT', target }
      : { actor, action: 'DELETE_TOTP_ACCOUNT', target: null, detail: 'suppression en masse (tous les comptes)' };
  } else if (resource === 'multifactorTrustedDevices' && target) {
    const principal = typeof req.query.principal === 'string' ? req.query.principal : target.split('@')[0];
    req._pendingAudit = { actor, action: 'REVOKE_TRUSTED_DEVICE', target: principal };
  } else if (resource === 'ssoSessions' && target) {
    const principal = typeof req.query.principal === 'string' ? req.query.principal : null;
    req._pendingAudit = { actor, action: 'REVOKE_SSO_SESSION', target: principal };
  }
  return next();
}

/**
 * Champs sensibles d'un compte TOTP renvoyés par les API Actuator (secret partagé,
 * code de validation, codes de secours) : aucune page ne les affiche, ils ne
 * doivent donc jamais atteindre le navigateur (mémoire, cache, onglet Réseau).
 */
const SENSITIVE_TOTP_FIELDS = ['secretKey', 'validationCode', 'scratchCodes'];

/**
 * Retire les champs sensibles d'un compte TOTP ou d'une liste de comptes (modifie les objets en place).
 *
 * @param {object|object[]} payload réponse JSON décodée des API Actuator
 * @returns {object|object[]} la même structure, sans `SENSITIVE_TOTP_FIELDS`
 */
function stripSensitiveTotpFields(payload) {
  const strip = (account) => {
    if (account && typeof account === 'object') {
      for (const field of SENSITIVE_TOTP_FIELDS) {
        delete account[field];
      }
    }
    return account;
  };
  return Array.isArray(payload) ? payload.map(strip) : strip(payload);
}

/** Vrai pour une lecture (GET) des comptes TOTP : seules ces réponses sont filtrées par `stripSensitiveTotpFields`. */
function isTotpRead(req) {
  return req.method === 'GET' && req.path.split('/')[1] === 'gauthCredentialRepository';
}

/**
 * Monte le relais CAS sur l'application.
 *
 * @param {import('express').Express} app application Express
 * @param {{ config: object, audit: { record: Function }, requireSession: import('express').RequestHandler }} deps
 *   configuration, journal d'activité et garde de session partagés avec le reste du BFF
 */
function mountCasModule(app, { config, audit, requireSession }) {
  // En-tête calculé une fois ; il ne quitte jamais le serveur (ajouté uniquement aux appels vers les API Actuator).
  const actuatorCredentials = `${config.actuatorUsername}:${config.actuatorPassword}`;
  const basicAuth = `Basic ${Buffer.from(actuatorCredentials).toString('base64')}`;

  /**
   * Relais vers les API Actuator du serveur CAS : l'appli n'utilise que la lecture (GET) et la
   * suppression (DELETE) - tout autre verbe (ex. POST /gauthCredentialRepository/import)
   * est refusé plutôt que relayé. Les réponses sont de petits documents JSON, on
   * les lit en entier pour pouvoir journaliser et retirer les champs sensibles.
   *
   * Chaîne : limitation de débit, session obligatoire, refus de DELETE hors profil administrateur,
   * préparation de l'audit, puis relais. Le contrôle du profil précède le relais : une suppression
   * refusée ne part jamais vers CAS et n'est pas journalisée.
   */
  app.use('/api', rateLimit(createRateLimiter(config.apiRateLimit ?? 300), '/api'), requireSession, async (req, res, next) => {
    // Le profil consultation lit seulement : toute suppression exige le profil administrateur.
    if (req.method === 'DELETE' && req.session.role !== ADMIN) {
      return res.status(403).json({ error: 'droits insuffisants' });
    }
    return next();
  }, prepareApiDeleteAudit, async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      return res.status(405).set('Allow', 'GET, DELETE').json({ error: 'méthode non autorisée' });
    }

    let upstream;
    try {
      // `redirect: 'manual'` : une redirection des API Actuator n'est pas suivie (les identifiants Basic
      // ne doivent pas être renvoyés vers une autre adresse). Délai de 15 s pour ne pas bloquer la requête.
      upstream = await fetch(`${config.casActuatorBaseUrl}${req.url}`, {
        method: req.method,
        headers: { Authorization: basicAuth, Accept: req.headers.accept || 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      logger.error("[bff] Actuator CAS injoignable", err);
      return res.status(502).json({ error: 'CAS injoignable' });
    }

    let body = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get('content-type') || 'application/json';

    // Journalisation seulement après un succès (2xx) de l'API Actuator : voir prepareApiDeleteAudit.
    if (req._pendingAudit && upstream.status >= 200 && upstream.status < 300) {
      const { actor, action, target, target_display, detail } = req._pendingAudit;
      audit.record(actor, action, target, target_display, detail);
    }
    if (isTotpRead(req) && contentType.includes('json')) {
      try {
        body = Buffer.from(JSON.stringify(stripSensitiveTotpFields(JSON.parse(body.toString('utf8')))));
      } catch {
        // Corps non JSON (erreur CAS en HTML par ex.) : transmis tel quel.
      }
    }
    return res.status(upstream.status).type(contentType).send(body);
  });
}

module.exports = { mountCasModule };
