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
 * Pages déjà connectées pour les tests de l'environnement réel : un compte ne se
 * connecte QU'UNE FOIS par lancement (mot de passe + TOTP), puis chaque test
 * reçoit une page neuve qui réutilise cette session. Cela évite de multiplier
 * les codes TOTP, que CAS refuse de rejouer.
 *
 * - `sophie` : administrateur ; `marc` : consultation ;
 * - `page` (fournie par Playwright) reste disponible pour les parcours sans
 * connexion.
 *
 * Ne fait PAS : la session n'est pas partagée entre deux lancements de la suite
 * (chaque lancement se reconnecte).
 */

import { test as base, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { MARC, seConnecter, SOPHIE, type Compte } from './connexion';

/** Cookies (session du BFF et de CAS) + miroir d'affichage de l'application, qui vit dans le sessionStorage de l'onglet. */
interface EtatSession {
  readonly cookies: Awaited<ReturnType<BrowserContext['storageState']>>;
  readonly miroir: ReadonlyArray<[string, string]>;
}

const URL_MIAM = process.env['MIAM_URL'] ?? 'http://localhost:8081';
const OPTIONS = { baseURL: URL_MIAM, locale: 'fr-FR' } as const;

async function ouvrirSession(browser: Browser, compte: Compte): Promise<EtatSession> {
  const contexte = await browser.newContext(OPTIONS);
  try {
    const page = await contexte.newPage();
    await seConnecter(page, compte);
    const miroir = await page.evaluate(() => Object.entries(sessionStorage));
    return { cookies: await contexte.storageState(), miroir };
  } finally {
    await contexte.close();
  }
}

async function pageConnectee(browser: Browser, etat: EtatSession, utiliser: (page: Page) => Promise<void>): Promise<void> {
  const contexte = await browser.newContext({ ...OPTIONS, storageState: etat.cookies });
  // sessionStorage n'est pas inclus dans storageState : on le réinjecte avant le chargement de chaque page de MIAM.
  await contexte.addInitScript(
    ({ origine, entrees }: { origine: string; entrees: Array<[string, string]> }) => {
      if (location.origin === origine) for (const [cle, valeur] of entrees) sessionStorage.setItem(cle, valeur);
    },
    { origine: new URL(URL_MIAM).origin, entrees: [...etat.miroir] },
  );
  try {
    await utiliser(await contexte.newPage());
  } finally {
    await contexte.close();
  }
}

export const test = base.extend<{ sophie: Page; marc: Page }, { etatSophie: EtatSession; etatMarc: EtatSession }>({
  etatSophie: [async ({ browser }, use) => { await use(await ouvrirSession(browser, SOPHIE)); }, { scope: 'worker', timeout: 120_000 }],
  etatMarc: [async ({ browser }, use) => { await use(await ouvrirSession(browser, MARC)); }, { scope: 'worker', timeout: 120_000 }],
  sophie: async ({ browser, etatSophie }, use) => { await pageConnectee(browser, etatSophie, use); },
  marc: async ({ browser, etatMarc }, use) => { await pageConnectee(browser, etatMarc, use); },
});

export { expect } from '@playwright/test';
