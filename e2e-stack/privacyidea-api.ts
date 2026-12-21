/**
 *  Ma-Moulinette - MIAM
 *  --------------
 *  Copyright (c) 2015-2026.
 *  Laurent HADJADJ <laurent_h@me.com>.
 *  SPDX-License-Identifier: AGPL-3.0-or-later.
 *  ---
 *  Vous pouvez obtenir une copie de la licence à l'adresse suivante :
 *  https://www.gnu.org/licenses/agpl-3.0.html
 */

/**
 * Accès DIRECT à l'API de l'instance privacyIDEA de test
 * (privacyidea/docker-compose.yml), indépendamment de MIAM :
 * prépare des jetons jetables avant un test et relit leur état après, pour
 * vérifier que l'interface a vraiment agi.
 *
 * Adresse et compte administrateur : variables `PI_BASE_URL`, `PI_ADMIN`,
 * `PI_ADMIN_PASS`, ou à défaut le fichier `privacyidea/.env` (ignoré par git,
 * voir privacyidea/.env.example).
 *
 * Ne fait PAS : jamais d'écriture ailleurs que sur des jetons dont le numéro de
 * série commence par `E2E-`.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Utilisateur et realm créés par privacyidea/amorcer.sh. */
export const UTILISATEUR_PI = 'daemon';
export const REALM_PI = 'miam-test';

const PREFIXE = 'E2E-';

function lireEnv(): Record<string, string> {
  const valeurs: Record<string, string> = {};
  try {
    for (const ligne of readFileSync(resolve(__dirname, '..', 'privacyidea', '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^([A-Z_]+)=(.*)$/.exec(ligne.trim());
      if (m?.[1]) valeurs[m[1]] = (m[2] ?? '').trim();
    }
  } catch {
    // Fichier absent : seules les variables d'environnement serviront.
  }
  return valeurs;
}

function reglages(): { base: string; admin: string; motDePasse: string } {
  const env = lireEnv();
  const base = process.env['PI_BASE_URL'] ?? `http://127.0.0.1:${env['PI_HTTP_PORT'] ?? '18080'}`;
  const admin = process.env['PI_ADMIN'] ?? env['PI_ADMIN'];
  const motDePasse = process.env['PI_ADMIN_PASS'] ?? env['PI_ADMIN_PASS'];
  if (!admin || !motDePasse) throw new Error('Compte administrateur privacyIDEA introuvable : renseigner PI_ADMIN et PI_ADMIN_PASS (ou privacyidea/.env).');
  return { base: base.replace(/\/$/, ''), admin, motDePasse };
}

let jwt: string | undefined;

async function appeler<T>(methode: string, chemin: string, corps?: Record<string, unknown>): Promise<T> {
  const { base, admin, motDePasse } = reglages();
  if (!jwt) {
    const auth = await fetch(`${base}/auth`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: admin, password: motDePasse }),
    });
    jwt = ((await auth.json()) as { result?: { value?: { token?: string } } }).result?.value?.token;
    if (!jwt) throw new Error('Authentification à privacyIDEA refusée.');
  }
  const url = methode === 'GET' && corps ? `${base}${chemin}?${new URLSearchParams(corps as Record<string, string>)}` : `${base}${chemin}`;
  const reponse = await fetch(url, {
    method: methode,
    // Pas de Content-Type sur GET / DELETE : privacyIDEA répond alors par une erreur.
    headers: methode === 'GET' || methode === 'DELETE' ? { Authorization: jwt } : { Authorization: jwt, 'Content-Type': 'application/json' },
    body: methode === 'GET' || methode === 'DELETE' ? undefined : JSON.stringify(corps ?? {}),
  });
  return (await reponse.json()) as T;
}

export interface EtatJeton { active: boolean; failcount: number; username: string }

/** Disponibilité de l'instance : permet de sauter proprement les tests si elle ne tourne pas. */
export async function privacyideaDisponible(): Promise<boolean> {
  try {
    const { base } = reglages();
    return (await fetch(`${base}/auth`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(3000) })).status > 0;
  } catch {
    return false;
  }
}

/** Crée un jeton TOTP jetable assigné à l'utilisateur de test, et le renvoie. */
export async function creerJeton(serial: string, assigne = true): Promise<string> {
  if (!serial.startsWith(PREFIXE)) throw new Error(`Numéro de série réservé aux tests : ${PREFIXE}…`);
  await supprimerJeton(serial);
  await appeler('POST', '/token/init', { type: 'totp', genkey: 1, serial, ...(assigne ? { user: UTILISATEUR_PI, realm: REALM_PI } : {}), description: 'Jeton jetable des tests e2e' });
  return serial;
}

/** Fait monter le compteur d'échecs d'un jeton par de mauvaises authentifications. */
export async function provoquerEchecs(serial: string, nombre: number): Promise<void> {
  await Promise.all(
    Array.from({ length: nombre }, () => appeler('POST', '/validate/check', { serial, pass: '000000' })),
  );
}

/** État du jeton, ou `null` s'il n'existe pas. */
export async function etatJeton(serial: string): Promise<EtatJeton | null> {
  const r = await appeler<{ result?: { value?: { tokens?: Array<{ active: boolean; failcount: number; username?: string }> } } }>('GET', '/token/', { serial });
  const jeton = r.result?.value?.tokens?.[0];
  return jeton ? { active: jeton.active, failcount: jeton.failcount, username: jeton.username ?? '' } : null;
}

export async function supprimerJeton(serial: string): Promise<void> {
  if (!serial.startsWith(PREFIXE)) throw new Error(`Suppression refusée hors des jetons ${PREFIXE}…`);
  await appeler('DELETE', `/token/${encodeURIComponent(serial)}`);
}

/** Nombre total de jetons (tous realms). */
export async function totalJetons(): Promise<number> {
  const r = await appeler<{ result?: { value?: { count?: number } } }>('GET', '/token/', { pagesize: '1' });
  return r.result?.value?.count ?? 0;
}
