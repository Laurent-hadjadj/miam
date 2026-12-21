'use strict';

/**
 * Modules activables du BFF (variable `MIAM_MODULES`).
 *
 * - `cas` : gestion des comptes TOTP, appareils de confiance et sessions SSO d'Apereo CAS. Toujours
 *   actif : la connexion des utilisateurs passe par CAS (CAS + TOTP).
 * - `privacyidea` : gestion des jetons et du journal d'audit de privacyIDEA CE. Optionnel, jamais
 *   utilisable sans CAS.
 */
const KNOWN_MODULES = ['cas', 'privacyidea'];

/** Valeur par défaut : comportement de la version 1.x (CAS seul). */
const DEFAULT_MODULES = ['cas'];

/**
 * Analyse la valeur de `MIAM_MODULES` (liste séparée par des virgules, casse et espaces ignorés).
 *
 * @param {string|undefined} raw valeur brute de la variable ; absente ou vide = `cas` seul
 * @returns {string[]} les modules actifs, sans doublon, dans l'ordre canonique (`cas` d'abord)
 * @throws {Error} module inconnu, ou liste sans `cas`
 */
function parseModules(raw) {
  if (raw === undefined || raw.trim() === '') {
    return [...DEFAULT_MODULES];
  }
  const requested = new Set(
    raw
      .split(',')
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
  const unknown = [...requested].filter((name) => !KNOWN_MODULES.includes(name));
  if (unknown.length > 0) {
    throw new Error(
      `MIAM_MODULES contient un module inconnu : ${unknown.join(', ')} (valeurs possibles : ${KNOWN_MODULES.join(', ')}).`,
    );
  }
  if (!requested.has('cas')) {
    throw new Error(
      'MIAM_MODULES doit contenir "cas" : la connexion passe par CAS, privacyIDEA ne s\'utilise qu\'avec lui (ex. MIAM_MODULES=cas,privacyidea).',
    );
  }
  return KNOWN_MODULES.filter((name) => requested.has(name));
}

module.exports = { KNOWN_MODULES, DEFAULT_MODULES, parseModules };
