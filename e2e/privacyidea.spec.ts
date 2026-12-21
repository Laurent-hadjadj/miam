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
 * Pages privacyIDEA (module optionnel, lecture seule), avec un BFF simulé.
 *
 * Contrats vérifiés :
 * - module non déployé : `/privacyidea` renvoie vers la gestion CAS et la barre d'outils n'a pas de lien ;
 * - module déployé : les trois sections (jetons, défis en cours, journal d'audit) s'affichent ;
 * - les jetons se filtrent (statut, recherche par série) et se paginent : les critères partent vers le BFF ;
 * - une panne de privacyIDEA affiche une alerte sans casser le reste de l'application.
 */

import { expect, test, type Page } from '@playwright/test';
import { mockActuator, withSession } from './fixtures';

const JETON = {
  serial: 'TOTP0001', type: 'totp', active: true, revoked: false, locked: false, failCount: 1, maxFail: 10, count: 0,
  description: 'Poste de Sophie', username: 'sophie.petite-coeur', userRealm: 'utilisateurs', rolloutState: '',
  createdAt: '2026-12-14T16:01:52.000Z', assignedAt: null, lastAuthAt: null,
};

async function withPrivacyidea(page: Page): Promise<string[]> {
  const requetes: string[] = [];
  await page.route('**/env.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: "window.__env = { modules: ['cas', 'privacyidea'] };" }),
  );
  await page.route('**/bff/privacyidea/**', (route) => {
    const url = new URL(route.request().url());
    requetes.push(url.pathname + url.search);
    const json = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname.endsWith('/summary')) return json({ tokens: 3, disabled: 1, unassigned: 1, challenges: 0 });
    if (url.pathname.endsWith('/tokens')) {
      const desactives = url.searchParams.get('active') === 'false';
      return json({
        count: desactives ? 1 : 3, page: 1, pagesize: 15,
        tokens: desactives
          ? [{ ...JETON, serial: 'TOTP0003', active: false, description: 'À désactiver' }]
          : [JETON, { ...JETON, serial: 'TOTP0002', username: '' }, { ...JETON, serial: 'TOTP0003', active: false }],
      });
    }
    if (url.pathname.endsWith('/challenges')) return json({ count: 0, challenges: [] });
    return json({
      count: 1, page: 1, pagesize: 15,
      entries: [{ id: 1, date: '2026-12-14T16:02:11.000Z', action: 'POST /validate/check', success: false, administrator: '', user: 'sophie.petite-coeur', realm: 'utilisateurs', serial: 'TOTP0001', tokenType: 'totp', info: 'wrong otp value' }],
    });
  });
  return requetes;
}

test.describe('privacyIDEA', () => {
  test('module non déployé : /privacyidea renvoie vers la gestion CAS, sans lien dans la barre d\'outils', async ({ page }) => {
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/privacyidea/tokens');

    await expect(page).toHaveURL('/cas/users');
    await expect(page.getByRole('link', { name: 'privacyIDEA' })).toHaveCount(0);
  });

  test('module déployé : la carte de la synthèse mène aux jetons', async ({ page }) => {
    await withPrivacyidea(page);
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/synthese');
    await expect(page.getByTestId('compteur-pi-jetons')).toHaveText('3');
    await expect(page.getByTestId('compteur-pi-desactives')).toHaveText('1');
    await page.getByTestId('ouvrir-privacyidea').click();

    await expect(page).toHaveURL('/privacyidea/tokens');
    await expect(page.getByRole('row', { name: /TOTP0001/ })).toContainText('Actif');
    await expect(page.getByRole('row', { name: /TOTP0002/ })).toContainText('Non assigné');
    await expect(page.getByRole('row', { name: /TOTP0003/ })).toContainText('Désactivé');
  });

  test('jetons : le filtre de statut et la recherche par série partent vers le BFF', async ({ page }) => {
    const requetes = await withPrivacyidea(page);
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/privacyidea/tokens');
    await expect(page.getByRole('row', { name: /TOTP0001/ })).toBeVisible();

    await page.getByLabel('Filtrer par statut').selectOption('disabled');
    await expect(page.getByRole('row', { name: /TOTP0003/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /TOTP0001/ })).toHaveCount(0);
    expect(requetes.some((r) => r.includes('/tokens') && r.includes('active=false'))).toBe(true);

    await page.getByLabel('Rechercher un numéro de série').fill('0003');
    await expect.poll(() => requetes.some((r) => r.includes('serial=0003'))).toBe(true);
  });

  test('administrateur : supprimer un jeton demande confirmation puis appelle le BFF', async ({ page }) => {
    await withPrivacyidea(page);
    const suppressions: string[] = [];
    await page.route('**/bff/privacyidea/tokens/TOTP0001', (route) =>
      route.request().method() === 'DELETE'
        ? (suppressions.push('DELETE'), route.fulfill({ contentType: 'application/json', body: '{"ok":true,"serial":"TOTP0001","action":"PI_DELETE_TOKEN"}' }))
        : route.fallback(),
    );
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/privacyidea/tokens');
    await page.getByRole('button', { name: 'Supprimer le jeton TOTP0001' }).click();
    const boite = page.getByRole('alertdialog');
    await expect(boite).toContainText('Supprimer définitivement le jeton TOTP0001');

    // Annuler ne supprime rien.
    await boite.getByRole('button', { name: /Annuler/ }).click();
    expect(suppressions).toHaveLength(0);

    await page.getByRole('button', { name: 'Supprimer le jeton TOTP0001' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Supprimer/ }).click();
    await expect.poll(() => suppressions.length).toBe(1);
  });

  test('profil consultation : aucune action d\'écriture proposée', async ({ page }) => {
    await withPrivacyidea(page);
    await withSession(page, 'utilisateur.consultation', 'consultation');
    await mockActuator(page, [], []);

    await page.goto('/privacyidea/tokens');
    await expect(page.getByRole('row', { name: /TOTP0001/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Supprimer le jeton/ })).toHaveCount(0);
  });

  test('défis en cours et journal d\'audit', async ({ page }) => {
    await withPrivacyidea(page);
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/privacyidea/challenges');
    await expect(page.getByText('Aucun défi en cours.')).toBeVisible();

    await page.getByRole('tab', { name: "Journal d'audit" }).click();
    await expect(page).toHaveURL('/privacyidea/audit');
    await expect(page.getByRole('row', { name: /wrong otp value/ })).toContainText('Échec');
  });

  test('privacyIDEA en panne : une alerte s\'affiche, le reste de l\'application répond', async ({ page }) => {
    await page.route('**/env.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: "window.__env = { modules: ['cas', 'privacyidea'] };" }),
    );
    await page.route('**/bff/privacyidea/**', (route) =>
      route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"privacyIDEA indisponible"}' }),
    );
    await withSession(page);
    await mockActuator(page, [], []);

    await page.goto('/privacyidea/tokens');
    await expect(page.getByRole('alert')).toContainText('privacyIDEA est indisponible');

    await page.getByRole('link', { name: 'CAS : gestion des utilisateurs' }).click();
    await expect(page).toHaveURL('/cas/users');
  });
});
