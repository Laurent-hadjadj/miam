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
 * Habilitations : ce que l'interface montre selon le profil de l'utilisateur.
 *
 * Le profil est décidé par le module BFF d'après les groupes AD (voir docs/architecture/integration-cas.md) ;
 * ces tests vérifient seulement que l'INTERFACE le reflète. Le refus réel (403) est testé côté serveur
 * (server/test/app.test.js).
 *
 * - `admin` : boutons de suppression ;
 * - `consultation` : lecture seule, aucun bouton d'action ; le journal (lien, tuile de compteur, page) reste accessible ;
 * - hors des groupes : le module BFF répond 403 à l'ouverture de session, message dédié sur l'accueil.
 *
 * Suivent deux contrôles voisins : la barre d'outils en mobile et la page d'information RGPD.
 */

import { expect, test } from '@playwright/test';
import { makeAccount, makeDevice, makeSession, mockActuator, mockBffSession, withSession } from './fixtures';

test.describe('Habilitations (profils issus des groupes AD)', () => {
  test('profil consultation : lecture seule, sans suppression, avec accès au journal', async ({ page }) => {
    await withSession(page, 'bob.lecteur', 'consultation');
    await mockActuator(page, [makeAccount('alice.martin')], [makeDevice('alice.martin')], [makeSession('alice.martin')]);
    await page.goto('/cas/users');

    await expect(page.getByRole('table', { name: 'Comptes TOTP' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Afficher les détails de alice.martin/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Supprimer|Révoquer/ })).toHaveCount(0);
    await expect(page.locator('.stat-tile')).toHaveCount(4);
    await expect(page.getByRole('link', { name: 'Journal' })).toBeVisible();
    await expect(page.getByText('Consultation', { exact: true })).toBeVisible();
  });

  test('profil consultation : la page /journal est accessible', async ({ page }) => {
    await withSession(page, 'bob.lecteur', 'consultation');
    await mockActuator(page, [], []);
    await page.goto('/journal');
    await expect(page).toHaveURL(/\/journal$/);
    await expect(page.getByRole('heading', { name: "Journal d'activité" })).toBeVisible();
  });

  test('profil administrateur : boutons de suppression et journal', async ({ page }) => {
    await withSession(page);
    await mockActuator(page, [makeAccount('alice.martin')], [makeDevice('alice.martin')], [makeSession('alice.martin')]);
    await page.goto('/cas/users');
    await expect(page.getByRole('button', { name: /Supprimer le compte TOTP de alice.martin/ })).toBeVisible();
    await expect(page.locator('.stat-tile')).toHaveCount(4);
    await expect(page.getByRole('link', { name: 'Journal' })).toBeVisible();
    await expect(page.getByText('Consultation', { exact: true })).toHaveCount(0);
  });

  test('utilisateur authentifié par CAS mais hors des groupes : message dédié, aucune session', async ({ page }) => {
    await mockBffSession(page, { status: 403 });
    await page.goto('/?ticket=ST-nh');
    await expect(page.getByRole('alert')).toContainText("n'est habilité à aucun profil");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  });
});

test('mobile : le bouton de déconnexion reste dans la fenêtre malgré les quatre liens et le nom', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await withSession(page, 'sophie.petite-coeur');
  await mockActuator(page, [makeAccount('alice.martin')], []);
  await page.goto('/cas/users');
  const boite = await page.getByRole('button', { name: 'Se déconnecter' }).boundingBox();
  expect(boite).not.toBeNull();
  expect(boite!.x + boite!.width).toBeLessThanOrEqual(375);
  expect(boite!.x).toBeGreaterThanOrEqual(0);
});

test.describe('Page d’information RGPD', () => {
  test('accessible depuis l’en-tête avant connexion, puis retour', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Informations sur vos données personnelles' }).click();
    await expect(page).toHaveURL(/\/informations$/);
    await expect(page).toHaveTitle('Informations personnelles - MIAM');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Informations sur vos données personnelles');
    await expect(page.getByText('conservé 12 mois')).toBeVisible();
    await page.getByRole('button', { name: 'Retour à la page précédente' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('accessible depuis la barre d’outils une fois connecté', async ({ page }) => {
    await withSession(page);
    await mockActuator(page, [makeAccount('alice.martin')], []);
    await page.goto('/cas/users');
    await page.getByRole('link', { name: 'Informations sur vos données personnelles' }).click();
    await expect(page).toHaveURL(/\/informations$/);
    await expect(page.locator('app-brand-header')).toHaveCount(0);
  });

  test('mobile : icône seule dans l’en-tête, sans débordement horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    const lien = page.getByRole('link', { name: 'Informations sur vos données personnelles' });
    await expect(lien).toBeVisible();
    await expect(lien).not.toContainText('Informations');
    const { largeurPage, largeurFenetre } = await page.evaluate(() => ({
      largeurPage: document.documentElement.scrollWidth,
      largeurFenetre: window.innerWidth,
    }));
    expect(largeurPage).toBeLessThanOrEqual(largeurFenetre);
    const boite = await lien.boundingBox();
    expect(boite!.width).toBeGreaterThanOrEqual(44);
    expect(boite!.height).toBeGreaterThanOrEqual(44);
  });
});
