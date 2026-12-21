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
 * Parcours réels sur l'environnement Docker complet (CAS 7.3.9, MongoDB, MIAM) :
 * voir docs/developpement/environnement-test-docker.md. Contrairement à `e2e/`,
 * rien n'est simulé : la connexion (mot de passe + TOTP) passe par le vrai CAS
 * et les listes viennent de son API Actuator.
 *
 * Lancement : `npm run e2e:stack` (environnement démarré, comptes amorcés par
 * `amorcer-totp.sh`).
 *
 * Ne fait PAS : aucun test de privacyIDEA ni des cas d'erreur de CAS (couverts
 * par `e2e/` et les tests du BFF).
 */

import { MARC, SOPHIE } from './connexion';
import { expect, test } from './fixtures';

const COMPTE_JETABLE = 'paul.durand';

test.describe('Environnement réel : connexion CAS avec MFA TOTP', () => {
  test('administrateur : liste les comptes TOTP et dispose des actions de suppression', async ({ sophie: page }) => {
        await page.goto('/cas/users');

    await expect(page.getByText(/Administration TOTP/).first()).toBeVisible();
    await expect(page.getByText(SOPHIE.identifiant).first()).toBeVisible();
    await expect(page.getByRole('button', { name: `Supprimer le compte TOTP de ${SOPHIE.identifiant}` })).toBeVisible();
    await expect(page.getByRole('link', { name: /Journal/ })).toBeVisible();
  });

  test('consultation : liste les comptes mais sans aucune action de suppression', async ({ marc: page }) => {
        await page.goto('/cas/users');

    await expect(page.getByText(MARC.identifiant).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Supprimer le compte TOTP/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Afficher les détails de/ }).first()).toBeVisible();
  });

  test('un compte inconnu de CAS n\'ouvre pas de session MIAM', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.waitForURL(/\/sso\/login/);
    await page.locator('#username').fill('inconnu.test');
    await page.locator('#password').fill('mauvais-mot-de-passe');
    await page.locator('#password').press('Enter');

    await expect(page).toHaveURL(/\/sso\/login/);
    await expect(page.locator('input[name=token]')).toHaveCount(0);
  });

  test('administrateur : supprime un compte TOTP avec confirmation, et l\'action est journalisée', async ({ sophie: page }) => {
        await page.goto('/cas/users');

    // Attendre la liste avant de décider de sauter le test : sinon elle est encore vide.
    await expect(page.getByRole('button', { name: `Supprimer le compte TOTP de ${SOPHIE.identifiant}` })).toBeVisible();
    const suppression = page.getByRole('button', { name: `Supprimer le compte TOTP de ${COMPTE_JETABLE}` });
    test.skip((await suppression.count()) === 0, `compte ${COMPTE_JETABLE} absent : relancer docker/environnement-test/amorcer-totp.sh`);

    await suppression.click();
    // La liste se vide avant la fin de la requête : on attend la réponse du serveur avant d'ouvrir le journal.
    const reponse = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes('/api/'));
    await page.getByRole('alertdialog').getByRole('button', { name: /Supprimer/ }).click();
    expect((await reponse).ok()).toBe(true);
    await expect(suppression).toHaveCount(0);

    await page.getByRole('link', { name: /Journal/ }).click();
    await expect(page.getByRole('row', { name: new RegExp(`${SOPHIE.identifiant}.*${COMPTE_JETABLE}`) }).first()).toBeVisible();
  });
});
