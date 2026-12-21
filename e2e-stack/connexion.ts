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
 * Connexion réelle à MIAM par CAS pour les tests de l'environnement Docker
 *  (docker/environnement-test) :
 * mot de passe, code TOTP calculé ici (RFC 6238, SHA-1, 6 chiffres, pas de
 * 30 s), puis refus de l'enregistrement de l'appareil de confiance. Comptes et
 * secrets : docs/developpement/environnement-test-docker.md.
 *
 * Ne fait PAS : aucune simulation réseau (tout passe par le vrai CAS, MongoDB
 * et le vrai BFF).
 */

import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

export interface Compte {
  readonly identifiant: string;
  readonly motDePasse: string;
  /** Secret TOTP en base32. */
  readonly secret: string;
}

export const SOPHIE: Compte = { identifiant: 'sophie.petit-coeur', motDePasse: 'MotDePasse-Test-1', secret: 'JBSWY3DPEHPK3PXP' };
export const MARC: Compte = { identifiant: 'marc.lecoq', motDePasse: 'MotDePasse-Test-2', secret: 'KRSXG5CTMVRXEZLU' };

const ALPHABET_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PAS_SECONDES = 30;

/** Décode une chaîne base32 (sans remplissage) en octets. */
function decoderBase32(texte: string): Buffer {
  const bits = [...texte].map((c) => ALPHABET_BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const octets = (bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2));
  return Buffer.from(octets);
}

/** Code TOTP du pas de temps donné (numéro de tranche de 30 s depuis 1970). */
export function codeTotp(secret: string, pas: number): string {
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(pas));
  const hmac = createHmac('sha1', decoderBase32(secret)).update(compteur).digest();
  const decalage = (hmac[hmac.length - 1] ?? 0) & 0xf;
  const valeur = (hmac.readUInt32BE(decalage) & 0x7fffffff) % 1_000_000;
  return String(valeur).padStart(6, '0');
}

/** Pas de temps déjà soumis à CAS par secret : CAS refuse qu'un même code serve deux fois (même lors d'un lancement précédent). */
const dejaUtilises = new Map<string, Set<number>>();

/**
 * Prochain pas à soumettre : la tranche courante, puis les précédentes, puis les
 * suivantes (CAS accepte une fenêtre autour de l'heure courante), en sautant
 * celles déjà utilisées. `tentative` décale le choix après un rejet.
 */
function prochainPas(secret: string, tentative: number): number {
  const courant = Math.floor(Date.now() / 1000 / PAS_SECONDES);
  const utilises = dejaUtilises.get(secret) ?? new Set<number>();
  const candidats = [0, -1, -2, 1, 2, -3, 3].map((d) => courant + d).filter((p) => !utilises.has(p));
  const pas = candidats[Math.min(tentative, candidats.length - 1)] ?? courant + 3;
  utilises.add(pas);
  dejaUtilises.set(secret, utilises);
  return pas;
}

/**
 * Ouvre MIAM, se connecte par CAS avec le compte donné et attend la page de
 * gestion. Un rejet du code (même tranche déjà utilisée lors d'un lancement
 * précédent) est retenté avec la tranche suivante.
 */
export async function seConnecter(page: Page, compte: Compte): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL(/\/sso\/login/);
  await page.locator('#username').fill(compte.identifiant);
  await page.locator('#password').fill(compte.motDePasse);
  await page.locator('#password').press('Enter');

  const champCode = page.locator('input[name=token]').first();
  for (let tentative = 0; tentative < 3; tentative++) {
    await champCode.waitFor();
    await champCode.fill(codeTotp(compte.secret, prochainPas(compte.secret, tentative)));
    await page.getByRole('button', { name: 'Se connecter' }).click();
    const passer = page.getByRole('button', { name: 'Passer' });
    // Soit CAS propose l'enregistrement de l'appareil (code accepté), soit il réaffiche le champ du code (code rejeté).
    await Promise.race([passer.waitFor(), page.waitForURL(/\/(cas\/users|synthese)/, { timeout: 15_000 }), page.waitForTimeout(8_000)]).catch(() => undefined);
    if (await passer.isVisible()) {
      await passer.click();
      break;
    }
    if (/\/(cas\/users|synthese)/.test(page.url())) break;
  }
  await expect(page).toHaveURL(/\/(cas\/users|synthese)/);
}
