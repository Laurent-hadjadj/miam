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
 * Modules déployés (variable `MIAM_MODULES` du BFF, exposée par `/env.js`) et navigation 2.0.0.
 *
 * Contrats vérifiés :
 * - CAS seul (défaut) : l'utilisateur arrive sur la gestion CAS, `/synthese` renvoie vers elle, et les adresses
 *   de la 1.x (`/users`, `/users/<utilisateur>`) redirigent vers `/cas/...` ;
 * - CAS + privacyIDEA : l'utilisateur arrive sur la synthèse, une carte par module, et la carte CAS mène à la
 *   gestion CAS.
 */

import { expect, test, type Page } from '@playwright/test';
import { makeAccount, makeDevice, makeSession, mockActuator, mockBffSession, withSession } from './fixtures';

/** Simule `/env.js` avec la liste de modules voulue (le reste retombe sur les défauts). */
async function withModules(page: Page, modules: string[]): Promise<void> {
  await page.route('**/env.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `window.__env = { modules: ${JSON.stringify(modules)} };` }),
  );
}

test.describe('Modules déployés', () => {
  test('CAS seul : un ticket valide ouvre directement la gestion CAS', async ({ page }) => {
    await mockBffSession(page, { username: 'sophie.petite-coeur' });
    await mockActuator(page, [], []);

    await page.goto('/?ticket=ST-fake-valid');

    await expect(page).toHaveURL('/cas/users');
    await expect(page.getByRole('link', { name: 'Synthèse' })).toHaveCount(0);
  });

  test('CAS seul : /synthese renvoie vers la gestion CAS', async ({ page }) => {
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/synthese');

    await expect(page).toHaveURL('/cas/users');
  });

  test('les adresses de la 1.x redirigent vers /cas/...', async ({ page }) => {
    await withSession(page);
    await mockActuator(page, [makeAccount('alice.martin')], [makeDevice('alice.martin')], [makeSession('alice.martin')]);

    await page.goto('/users');
    await expect(page).toHaveURL('/cas/users');

    await page.goto('/users/alice.martin');
    await expect(page).toHaveURL('/cas/users/alice.martin');
  });

  test('CAS + privacyIDEA : un ticket valide ouvre la synthèse, avec une carte par module', async ({ page }) => {
    await withModules(page, ['cas', 'privacyidea']);
    await mockBffSession(page, { username: 'sophie.petite-coeur' });
    await mockActuator(page, [makeAccount('alice.martin'), makeAccount('bob.bernard')], [makeDevice('alice.martin')], []);

    await page.goto('/?ticket=ST-fake-valid');

    await expect(page).toHaveURL('/synthese');
    await expect(page.getByRole('heading', { name: 'Synthèse', level: 1 })).toBeVisible();
    await expect(page.getByTestId('compteur-cas-comptes')).toHaveText('2');
    await expect(page.getByTestId('compteur-cas-appareils')).toHaveText('1');
    await expect(page.getByRole('heading', { name: /privacyIDEA/ })).toBeVisible();
    await expect(page.getByTestId('compteur-pi-jetons')).toHaveText('indisponible');
    await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
  });

  test('CAS + privacyIDEA : la carte CAS mène à la gestion CAS', async ({ page }) => {
    await withModules(page, ['cas', 'privacyidea']);
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/synthese');
    await page.getByTestId('ouvrir-cas').click();

    await expect(page).toHaveURL('/cas/users');
  });
});
