'use strict';

/**
 * Module privacyIDEA du BFF (lecture seule) : jetons, défis en cours, journal d'audit et synthèse.
 * Monté par `createApp` uniquement quand `MIAM_MODULES` contient `privacyidea`.
 *
 * Principes :
 * - le navigateur ne parle jamais à privacyIDEA : le BFF s'authentifie avec un compte de service
 *   (`POST /auth`), garde le JWT en mémoire et le renouvelle avant son expiration (une heure par
 *   défaut) ou après un 401 ;
 * - seuls des `GET` sont émis vers privacyIDEA, et seuls des `GET` sont acceptés ici (405 sinon) ;
 * - les réponses ne sont jamais relayées telles quelles : chaque objet passe par une liste blanche de
 *   champs (pas de `info` brut, d'adresse IP ni de graine), et les dates sont ramenées en ISO 8601 UTC ;
 * - les paramètres du navigateur sont validés (taille de page bornée, caractères autorisés) avant
 *   d'être transmis ;
 * - toute erreur côté privacyIDEA devient un 502 générique, le détail ne va que dans le journal technique.
 *
 * Contrat relevé sur privacyIDEA 3.13.3 : voir docs/architecture/integration-privacyidea.md.
 */
const express = require('express');
const logger = require('../logger');
const { ADMIN } = require('../roles');
const { createTlsFetch } = require('./pi-fetch');
const { createRateLimiter, rateLimit } = require('../rate-limit');

/** Taille de page maximale acceptée du navigateur. */
const MAX_PAGE_SIZE = 100;
/** Taille de page par défaut. */
const DEFAULT_PAGE_SIZE = 15;
/** Durée de conservation du résumé de la synthèse, en millisecondes. */
const SUMMARY_TTL_MS = 30_000;
/** Marge avant l'expiration du JWT à partir de laquelle on se réauthentifie. */
const JWT_MARGIN_MS = 60_000;
/** Durée de vie supposée d'un JWT dont l'expiration est illisible (le défaut de privacyIDEA est d'une heure). */
const JWT_FALLBACK_MS = 50 * 60_000;
/** Délai maximal d'un appel vers privacyIDEA. */
const TIMEOUT_MS = 15_000;
/** Série d'un jeton : lettres, chiffres, point, tiret, souligné ; jamais de joker. */
const SERIAL_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
const WRITE_PATH = /^\/tokens\/[^/]+\/(disable|enable|reset|unassign)$/;
const DELETE_PATH = /^\/tokens\/[^/]+$/;
/** Colonnes de tri acceptées pour la liste des jetons. */
const TOKEN_SORT_COLUMNS = ['serial', 'tokentype', 'username', 'active', 'failcount', 'description'];
/** Valeur de filtre acceptée (texte, jokers `*`) : aucun caractère de contrôle ni séparateur d'URL. */
const FILTER_VALUE = /^[\p{L}\p{N}_.@*\- ]{1,64}$/u;

/** Erreur d'un appel vers privacyIDEA ; `code` est celui de privacyIDEA quand il en donne un. */
class PrivacyideaError extends Error {
  constructor(message, { code = null, status = null } = {}) {
    super(message);
    this.name = 'PrivacyideaError';
    this.code = code;
    this.status = status;
  }
}

/** Erreur de paramètre venant du navigateur (400). */
class BadParameter extends Error {}

/**
 * Ajoute `Z` aux dates sans fuseau (journal et défis de privacyIDEA sont en UTC) et renvoie une
 * chaîne ISO 8601, ou `null` si la valeur n'est pas une date.
 *
 * @param {unknown} value date brute de privacyIDEA
 * @returns {string|null}
 */
function toIsoUtc(value) {
  if (typeof value !== 'string' || value === '') return null;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value);
  const date = new Date(hasZone ? value : `${value}Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Liste blanche d'un jeton : les champs utiles à l'affichage, rien d'autre (ni `info` brut, ni graine).
 *
 * @param {object} raw jeton renvoyé par `GET /token/`
 */
function normalizeToken(raw) {
  const info = raw && typeof raw.info === 'object' && raw.info ? raw.info : {};
  return {
    serial: String(raw.serial ?? ''),
    type: String(raw.tokentype ?? ''),
    active: raw.active === true,
    revoked: raw.revoked === true,
    locked: raw.locked === true,
    failCount: Number(raw.failcount ?? 0),
    maxFail: Number(raw.maxfail ?? 0),
    count: Number(raw.count ?? 0),
    description: String(raw.description ?? ''),
    username: String(raw.username ?? ''),
    userRealm: String(raw.user_realm ?? ''),
    rolloutState: String(raw.rollout_state ?? ''),
    createdAt: toIsoUtc(info.creation_date),
    assignedAt: toIsoUtc(info.assignment_date),
    lastAuthAt: toIsoUtc(info.last_auth),
  };
}

/**
 * Liste blanche d'une entrée du journal d'audit (sans adresse IP du client ni utilisateur HTTP).
 *
 * @param {object} raw entrée de `auditdata` renvoyée par `GET /audit/`
 */
function normalizeAuditEntry(raw) {
  return {
    id: Number(raw.number ?? 0),
    date: toIsoUtc(raw.date),
    action: String(raw.action ?? ''),
    success: raw.success === 1 || raw.success === true,
    administrator: String(raw.administrator ?? ''),
    user: String(raw.user ?? ''),
    realm: String(raw.realm ?? ''),
    serial: String(raw.serial ?? ''),
    tokenType: String(raw.token_type ?? ''),
    info: String(raw.info ?? ''),
  };
}

/**
 * Liste blanche d'un défi en cours. Le contrat n'a pas encore été relevé sur une instance (la liste
 * était vide) : les noms de champs suivent la documentation et restent à confirmer.
 *
 * @param {object} raw défi renvoyé par `GET /token/challenges/`
 */
function normalizeChallenge(raw) {
  return {
    serial: String(raw.serial ?? ''),
    transactionId: String(raw.transaction_id ?? ''),
    createdAt: toIsoUtc(raw.timestamp),
    expiresAt: toIsoUtc(raw.expiration),
    receivedCount: Number(raw.received_count ?? 0),
    otpValid: raw.otp_valid === true,
  };
}

/** Lit l'expiration (`exp`, en secondes) d'un JWT sans en vérifier la signature (simple planification). */
function jwtExpiryMs(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * Cause réseau lisible d'un échec de `fetch` (code Node : DEPTH_ZERO_SELF_SIGNED_CERT, ECONNREFUSED,
 * ENOTFOUND, UND_ERR_CONNECT_TIMEOUT…). Seul le code est repris : jamais l'URL ni un corps de réponse.
 */
function networkCause(err) {
  const code = err?.cause?.code ?? err?.code ?? err?.name;
  return code ? `${err.message} : ${code}` : String(err?.message ?? err);
}

/**
 * Client privacyIDEA : authentification du compte de service, JWT en mémoire, un seul appel
 * `POST /auth` à la fois, nouvelle tentative unique après un 401.
 *
 * @param {{ baseUrl: string, username: string, password: string, realm: string }} settings paramètres du compte de service
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [options] injections pour les tests
 */
function createPrivacyideaClient(
  settings,
  { fetchImpl = settings.ca || settings.tlsServername ? createTlsFetch({ ca: settings.ca, servername: settings.tlsServername }) : fetch, now = Date.now } = {},
) {
  let jwt = null;
  let jwtExpiresAt = 0;
  let pendingLogin = null;

  async function login() {
    let response;
    try {
      response = await fetchImpl(`${settings.baseUrl}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ username: settings.username, password: settings.password }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new PrivacyideaError(`serveur injoignable (${networkCause(err)})`);
    }
    const body = await response.json().catch(() => null);
    const token = body?.result?.value?.token;
    if (!response.ok || !body?.result?.status || typeof token !== 'string') {
      throw new PrivacyideaError('authentification du compte de service refusée', {
        code: body?.result?.error?.code ?? null,
        status: response.status,
      });
    }
    jwt = token;
    jwtExpiresAt = jwtExpiryMs(token) ?? now() + JWT_FALLBACK_MS;
  }

  /** Une seule authentification en vol : les requêtes simultanées attendent la même. */
  function ensureLogin() {
    if (jwt && now() < jwtExpiresAt - JWT_MARGIN_MS) return Promise.resolve();
    pendingLogin ??= login().finally(() => {
      pendingLogin = null;
    });
    return pendingLogin;
  }

  function forget() {
    jwt = null;
    jwtExpiresAt = 0;
  }

  /**
   * Appel authentifié ; renvoie `result.value`.
   *
   * @param {'GET'|'POST'|'DELETE'} method
   * @param {string} path chemin (ex. `/token/`)
   * @param {Record<string, string|number|boolean|undefined>} [params] paramètres de requête (GET) ou champs de formulaire (POST) ; les valeurs absentes sont ignorées
   * @throws {PrivacyideaError} réponse en erreur, `status: false` ou réseau indisponible
   */
  async function send(method, path, params = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') query.set(key, String(value));
    }
    const inBody = method === 'POST';
    const url = `${settings.baseUrl}${path}${!inBody && query.size > 0 ? `?${query}` : ''}`;

    for (let attempt = 0; attempt < 2; attempt++) {
      await ensureLogin();
      let response;
      try {
        response = await fetchImpl(url, {
          method,
          headers: {
            Authorization: jwt,
            Accept: 'application/json',
            ...(inBody ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          },
          ...(inBody ? { body: query } : {}),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        throw new PrivacyideaError(`serveur injoignable (${networkCause(err)})`);
      }
      if (response.status === 401 && attempt === 0) {
        // JWT refusé (expiré côté serveur, serveur redémarré) : une seule nouvelle authentification. Un 401 signifie
        // que la requête n'a pas été exécutée : la rejouer, y compris une écriture, ne la fait pas deux fois.
        forget();
        continue;
      }
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.result?.status) {
        throw new PrivacyideaError('réponse en erreur', {
          code: body?.result?.error?.code ?? null,
          status: response.status,
        });
      }
      return body.result.value;
    }
    throw new PrivacyideaError('authentification refusée après renouvellement', { status: 401 });
  }

  return {
    get: (path, params) => send('GET', path, params),
    post: (path, fields) => send('POST', path, fields),
    delete: (path) => send('DELETE', path),
  };
}

/** Entier borné issu d'un paramètre de requête ; absent = `fallback`. */
function boundedInt(raw, { fallback, min, max, name }) {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new BadParameter(`${name} doit être un entier entre ${min} et ${max}`);
  }
  return value;
}

/** Valeur de filtre texte validée ; absente ou vide = `undefined`. */
function filterValue(raw, name) {
  if (raw === undefined || raw === '') return undefined;
  if (typeof raw !== 'string' || !FILTER_VALUE.test(raw)) {
    throw new BadParameter(`${name} contient des caractères non autorisés`);
  }
  return raw;
}

/** Booléen « true »/« false » validé ; absent = `undefined`. */
function booleanFilter(raw, name) {
  if (raw === undefined || raw === '') return undefined;
  if (raw !== 'true' && raw !== 'false') {
    throw new BadParameter(`${name} doit valoir true ou false`);
  }
  return raw;
}

/** Entourent de jokers une recherche saisie sans joker (recherche « contient »). */
function contains(value) {
  return value === undefined || value.includes('*') ? value : `*${value}*`;
}

/**
 * Monte les routes `${prefixUrl}/bff/privacyidea/*` (lecture seule).
 *
 * @param {import('express').Express} app application Express (la session est déjà montée)
 * @param {{ config: object, audit: { record: Function }, requireSession: import('express').RequestHandler, client?: ReturnType<typeof createPrivacyideaClient> }} deps
 *   `client` n'est fourni que par les tests
 */
function mountPrivacyideaModule(app, { config, audit, requireSession, client }) {
  const pi = client ?? createPrivacyideaClient(config.privacyidea);
  const realm = config.privacyidea.realm;
  const router = express.Router();
  const base = `${config.prefixUrl}/bff/privacyidea`;

  router.use(rateLimit(createRateLimiter(config.apiRateLimit ?? 300), base));
  router.use(requireSession);
  // Lecture partout ; écriture uniquement sur un jeton désigné par sa série : POST /tokens/:serial/<action> et
  // DELETE /tokens/:serial. Tout autre couple verbe / chemin est refusé avant d'atteindre privacyIDEA.
  router.use((req, res, next) => {
    const allowed =
      req.method === 'GET' ||
      (req.method === 'POST' && WRITE_PATH.test(req.path)) ||
      (req.method === 'DELETE' && DELETE_PATH.test(req.path));
    return allowed ? next() : res.status(405).set('Allow', 'GET').json({ error: 'méthode non autorisée' });
  });

  /** Enveloppe commune : 400 pour un paramètre invalide, 502 générique pour un échec amont. */
  const handler = (fn) => async (req, res) => {
    try {
      return res.json(await fn(req));
    } catch (err) {
      if (err instanceof BadParameter) {
        return res.status(400).json({ error: err.message });
      }
      logger.error('[bff] privacyIDEA : appel en échec', err);
      return res.status(502).json({ error: 'privacyIDEA indisponible' });
    }
  };

  router.get('/tokens', handler(async (req) => {
    const page = boundedInt(req.query.page, { fallback: 1, min: 1, max: 100_000, name: 'page' });
    const pagesize = boundedInt(req.query.pagesize, { fallback: DEFAULT_PAGE_SIZE, min: 1, max: MAX_PAGE_SIZE, name: 'pagesize' });
    const sortby = req.query.sortby;
    if (sortby !== undefined && !TOKEN_SORT_COLUMNS.includes(sortby)) {
      throw new BadParameter(`sortby doit être l'une de : ${TOKEN_SORT_COLUMNS.join(', ')}`);
    }
    if (req.query.sortdir !== undefined && !['asc', 'desc'].includes(req.query.sortdir)) {
      throw new BadParameter('sortdir doit valoir asc ou desc');
    }
    const user = filterValue(req.query.user, 'user');
    const params = {
      page,
      pagesize,
      sortby,
      sortdir: sortby ? (req.query.sortdir ?? 'asc') : undefined,
      serial: contains(filterValue(req.query.serial, 'serial')),
      type: filterValue(req.query.type, 'type'),
      active: booleanFilter(req.query.active, 'active'),
      assigned: booleanFilter(req.query.assigned, 'assigned'),
      user,
      // `realm` n'a de sens qu'avec `user` : sans lui, il restreindrait aux seuls jetons du realm.
      realm: user ? realm : undefined,
    };
    try {
      const value = await pi.get('/token/', params);
      return { count: Number(value.count ?? 0), page, pagesize, tokens: (value.tokens ?? []).map(normalizeToken) };
    } catch (err) {
      // Utilisateur inconnu du realm (ERR904) : ce n'est pas une panne, la recherche n'a simplement aucun résultat.
      if (err instanceof PrivacyideaError && err.code === 904) {
        return { count: 0, page, pagesize, tokens: [] };
      }
      throw err;
    }
  }));

  router.get('/challenges', handler(async () => {
    const value = await pi.get('/token/challenges/', { pagesize: MAX_PAGE_SIZE });
    return { count: Number(value.count ?? 0), challenges: (value.challenges ?? []).map(normalizeChallenge) };
  }));

  router.get('/audit', handler(async (req) => {
    const page = boundedInt(req.query.page, { fallback: 1, min: 1, max: 100_000, name: 'page' });
    const pagesize = boundedInt(req.query.pagesize, { fallback: DEFAULT_PAGE_SIZE, min: 1, max: MAX_PAGE_SIZE, name: 'pagesize' });
    const success = req.query.success;
    if (success !== undefined && success !== '' && !['0', '1'].includes(success)) {
      throw new BadParameter('success doit valoir 0 ou 1');
    }
    const value = await pi.get('/audit/', {
      page,
      page_size: pagesize,
      sortorder: 'desc',
      user: filterValue(req.query.user, 'user'),
      serial: contains(filterValue(req.query.serial, 'serial')),
      action: contains(filterValue(req.query.action, 'action')),
      success,
    });
    return { count: Number(value.count ?? 0), page, pagesize, entries: (value.auditdata ?? []).map(normalizeAuditEntry) };
  }));

  // Résumé de la synthèse : quatre compteurs, gardés quelques secondes pour ne pas solliciter
  // privacyIDEA à chaque ouverture de la page.
  router.get('/summary', handler(async () => {
    if (summaryCache && Date.now() < summaryCache.expiresAt) return summaryCache.value;
    const total = (params) => pi.get('/token/', { pagesize: 1, ...params }).then((v) => Number(v.count ?? 0));
    const [tokens, disabled, unassigned, challenges] = await Promise.all([
      total({}),
      total({ active: 'false' }),
      total({ assigned: 'false' }),
      pi.get('/token/challenges/', { pagesize: 1 }).then((v) => Number(v.count ?? 0)),
    ]);
    const value = { tokens, disabled, unassigned, challenges };
    summaryCache = { value, expiresAt: Date.now() + SUMMARY_TTL_MS };
    return value;
  }));

  // Caches du résumé, déclarés ici pour que les écritures puissent les invalider.
  let summaryCache = null;
  let auditSummaryCache = null;

  // --- Écritures : profil administrateur, jeton existant, journal MIAM après succès -----------------------------------
  const writeLimiter = rateLimit(createRateLimiter(config.loginRateLimit ?? 20), `${base} (écritures)`);

  /**
   * Exécute une action sur UN jeton. Chaîne : profil administrateur (403 sinon, sans appel amont), série valide,
   * jeton retrouvé par sa série exacte (404 sinon), appel privacyIDEA, puis entrée du journal MIAM. Rien n'est
   * journalisé si privacyIDEA échoue ; les compteurs en cache sont invalidés après un succès.
   */
  const writeHandler = (action) => async (req, res) => {
    if (req.session.role !== ADMIN) {
      return res.status(403).json({ error: 'droits insuffisants' });
    }
    try {
      const serial = String(req.params.serial ?? '');
      if (!SERIAL_PATTERN.test(serial)) throw new BadParameter('numéro de série invalide');
      const found = await pi.get('/token/', { serial, pagesize: 1 });
      const token = (found.tokens ?? []).find((candidate) => candidate.serial === serial);
      if (!token) return res.status(404).json({ error: 'jeton introuvable' });

      const value = await action.call(serial);
      // privacyIDEA renvoie le nombre de jetons touchés : 0 ou false = rien n'a été modifié.
      if (value === 0 || value === false) {
        return res.status(409).json({ error: 'aucun jeton modifié' });
      }
      audit.record(req.session.username, action.audit, serial, token.username || null, null, undefined, 'privacyidea');
      summaryCache = null;
      auditSummaryCache = null;
      return res.json({ ok: true, serial, action: action.audit });
    } catch (err) {
      if (err instanceof BadParameter) return res.status(400).json({ error: err.message });
      logger.error('[bff] privacyIDEA : écriture en échec', err);
      return res.status(502).json({ error: 'privacyIDEA indisponible' });
    }
  };

  /** Actions disponibles : nom de route, entrée de journal MIAM, appel privacyIDEA (série validée au préalable). */
  const POST_ACTIONS = {
    disable: { audit: 'PI_DISABLE_TOKEN', call: (serial) => pi.post('/token/disable', { serial }) },
    enable: { audit: 'PI_ENABLE_TOKEN', call: (serial) => pi.post('/token/enable', { serial }) },
    reset: { audit: 'PI_RESET_FAILCOUNT', call: (serial) => pi.post('/token/reset', { serial }) },
    unassign: { audit: 'PI_UNASSIGN_TOKEN', call: (serial) => pi.post('/token/unassign', { serial }) },
  };
  for (const [name, action] of Object.entries(POST_ACTIONS)) {
    router.post(`/tokens/:serial/${name}`, writeLimiter, writeHandler(action));
  }
  router.delete('/tokens/:serial', writeLimiter, writeHandler({
    audit: 'PI_DELETE_TOKEN',
    call: (serial) => pi.delete(`/token/${encodeURIComponent(serial)}`),
  }));

  // Résumé du journal (total, réussies, échecs), gardé quelques secondes comme le résumé des jetons.
  router.get('/audit-summary', handler(async () => {
    if (auditSummaryCache && Date.now() < auditSummaryCache.expiresAt) return auditSummaryCache.value;
    const total = (params) => pi.get('/audit/', { page_size: 1, ...params }).then((v) => Number(v.count ?? 0));
    const [all, success, failure] = await Promise.all([total({}), total({ success: '1' }), total({ success: '0' })]);
    const value = { total: all, success, failure };
    auditSummaryCache = { value, expiresAt: Date.now() + SUMMARY_TTL_MS };
    return value;
  }));

  app.use(base, router);
}

module.exports = {
  mountPrivacyideaModule,
  createPrivacyideaClient,
  PrivacyideaError,
  normalizeToken,
  normalizeAuditEntry,
  normalizeChallenge,
  toIsoUtc,
};
