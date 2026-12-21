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
 * Parcours réels du module privacyIDEA : MIAM (module `cas,privacyidea`) face à
 * l'instance de test privacyIDEA.
 * Chaque action de l'interface est contrôlée en relisant l'état du jeton
 * DIRECTEMENT dans privacyIDEA.
 *
 * Prérequis : environnement Docker démarré avec `MIAM_MODULES=cas,privacyidea`
 * (voir docs/developpement/environnement-test-docker.md) et instance privacyIDEA
 *  amorcée. Les tests sautent d'eux-mêmes si le module n'est pas déployé ou si
 * l'instance ne répond pas.
 *
 * Ne fait PAS : ne touche qu'aux jetons `E2E-…` créés par les tests ; ne teste
 * pas un vrai serveur privacyIDEA de production.
 */

import { type Page } from '@playwright/test';
import { SOPHIE } from './connexion';
import { expect, test } from './fixtures';
import { creerJeton, etatJeton, privacyideaDisponible, provoquerEchecs, supprimerJeton, totalJetons } from './privacyidea-api';

const SERIE = 'E2E-ACTIONS';
const SERIE_SUPPRESSION = 'E2E-SUPPRESSION';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.skip(!(await privacyideaDisponible()), 'instance privacyIDEA de test injoignable (voir privacyidea/docker-compose.yml)');
});

test.beforeEach(async ({ page }) => {
  const env = await (await page.request.get('/env.js')).text();
  test.skip(!/"modules":\[[^\]]*"privacyidea"/.test(env), 'module privacyIDEA non déployé (MIAM_MODULES=cas,privacyidea)');
});

test.afterAll(async () => {
  await supprimerJeton(SERIE).catch(() => undefined);
  await supprimerJeton(SERIE_SUPPRESSION).catch(() => undefined);
});

/** Ouvre la liste des jetons filtrée sur un numéro de série, pour ne voir que la ligne testée. */
async function ouvrirJeton(page: Page, serial: string): Promise<void> {
  await page.goto('/privacyidea/tokens');
  await page.getByLabel('Rechercher un numéro de série').fill(serial);
  await expect(page.getByRole('row').filter({ hasText: serial })).toBeVisible();
}

test.describe('Environnement réel : synthèse et lecture (CAS + privacyIDEA)', () => {
  test('la synthèse affiche les deux modules et mène aux jetons', async ({ sophie: page }) => {
        await page.goto('/synthese');

    await expect(page.getByTestId('compteur-pi-jetons')).toHaveText(String(await totalJetons()));
    await expect(page.getByTestId('ouvrir-privacyidea')).toBeVisible();
    await page.getByTestId('ouvrir-privacyidea').click();
    await expect(page).toHaveURL(/\/privacyidea\/tokens/);
    await expect(page.getByRole('table', { name: 'Jetons privacyIDEA' })).toBeVisible();
  });

  test('jetons : la liste, la recherche par série et le tri répondent', async ({ sophie: page }) => {
    await creerJeton(SERIE);
        await ouvrirJeton(page, SERIE);

    const ligne = page.getByRole('row', { name: new RegExp(SERIE) });
    await expect(ligne).toContainText('Actif');
    await expect(ligne).toContainText('daemon');

    await page.getByLabel('Rechercher un numéro de série').fill('');
    await page.getByRole('columnheader', { name: /Série/ }).click();
    await expect(page.getByRole('columnheader', { name: /Série/ })).toHaveAttribute('aria-sort', /ascending|descending/);
  });

  test('défis, journal d\'audit et compteurs Succès / Échecs', async ({ sophie: page }) => {
    await creerJeton(SERIE);
    await provoquerEchecs(SERIE, 2);
    
    await page.goto('/privacyidea/challenges');
    await expect(page.getByText('Défis en cours').first()).toBeVisible();

    await page.goto('/privacyidea/audit');
    await expect(page.getByText('Entrées au journal')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Statistiques du journal' }).getByText('Échecs')).toBeVisible();
    await expect(page.getByRole('table').getByRole('row').nth(1)).toBeVisible();
  });

  test('consultation : lit les jetons mais aucune action d\'écriture n\'est proposée', async ({ marc: page }) => {
    await creerJeton(SERIE);
        await ouvrirJeton(page, SERIE);

    await expect(page.getByRole('button', { name: /le jeton E2E-ACTIONS/ })).toHaveCount(0);
  });
});

test.describe('Environnement réel : actions sur un jeton (administrateur)', () => {
  test('désactiver puis activer : l\'état change dans privacyIDEA', async ({ sophie: page }) => {
    await creerJeton(SERIE);
        await ouvrirJeton(page, SERIE);

    await page.getByRole('button', { name: `Désactiver le jeton ${SERIE}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Désactiver/ }).click();
    await expect(page.getByRole('row', { name: new RegExp(SERIE) })).toContainText('Désactivé');
    expect((await etatJeton(SERIE))?.active).toBe(false);

    await page.getByRole('button', { name: `Activer le jeton ${SERIE}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Activer/ }).click();
    await expect(page.getByRole('row', { name: new RegExp(SERIE) })).toContainText('Actif');
    expect((await etatJeton(SERIE))?.active).toBe(true);
  });

  test('remise à zéro du compteur d\'échecs', async ({ sophie: page }) => {
    await creerJeton(SERIE);
    await provoquerEchecs(SERIE, 2);
    expect((await etatJeton(SERIE))?.failcount).toBe(2);
        await ouvrirJeton(page, SERIE);

    await page.getByRole('button', { name: `Remettre à zéro le compteur d'échecs du jeton ${SERIE}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Remettre|Confirmer|Oui/ }).click();
    await expect.poll(async () => (await etatJeton(SERIE))?.failcount).toBe(0);
  });

  test('retrait d\'assignation : le jeton n\'a plus d\'utilisateur', async ({ sophie: page }) => {
    await creerJeton(SERIE);
        await ouvrirJeton(page, SERIE);

    await page.getByRole('button', { name: `Retirer l'assignation du jeton ${SERIE}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Retirer|Confirmer|Oui/ }).click();
    await expect(page.getByRole('row', { name: new RegExp(SERIE) })).toContainText('Non assigné');
    expect((await etatJeton(SERIE))?.username).toBe('');
  });

  test('suppression : annuler ne supprime rien, confirmer supprime dans privacyIDEA', async ({ sophie: page }) => {
    await creerJeton(SERIE_SUPPRESSION);
        await ouvrirJeton(page, SERIE_SUPPRESSION);

    await page.getByRole('button', { name: `Supprimer le jeton ${SERIE_SUPPRESSION}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Annuler/ }).click();
    expect(await etatJeton(SERIE_SUPPRESSION)).not.toBeNull();

    await page.getByRole('button', { name: `Supprimer le jeton ${SERIE_SUPPRESSION}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Supprimer/ }).click();
    await expect(page.getByRole('row', { name: new RegExp(SERIE_SUPPRESSION) })).toHaveCount(0);
    // La liste se recharge avant la fin de la suppression : on attend l'état réel dans privacyIDEA.
    await expect.poll(() => etatJeton(SERIE_SUPPRESSION)).toBeNull();
  });

  test('toutes ces actions sont inscrites au journal de MIAM avec le service privacyIDEA', async ({ sophie: page }) => {
        await page.goto('/journal');

    const ligne = page.getByRole('row', { name: new RegExp(`${SOPHIE.identifiant}.*privacyIDEA.*${SERIE_SUPPRESSION}`) }).first();
    await expect(ligne).toContainText('Suppression jeton privacyIDEA');
    await expect(page.getByRole('row', { name: new RegExp(`privacyIDEA.*Désactivation jeton privacyIDEA.*${SERIE}`) }).first()).toBeVisible();
  });
});
