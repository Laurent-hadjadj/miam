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

import { defineConfig, devices } from '@playwright/test';

/**
 * Tests e2e sur l'environnement Docker complet (docs/developpement/
 * environnement-test-docker.md) : aucun serveur n'est lancé ici, MIAM, CAS et
 * MongoDB doivent déjà tourner. `MIAM_URL` change l'adresse de MIAM (défaut :
 * http://localhost:8081).
 *
 * Exécution en série (un seul worker) : les tests partagent les mêmes comptes,
 * et CAS refuse qu'un code TOTP serve deux fois dans la même tranche de 30
 * secondes.
 */
export default defineConfig({
  testDir: './e2e-stack',
  globalSetup: './e2e-stack/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 90_000,
  use: {
    baseURL: process.env['MIAM_URL'] ?? 'http://localhost:8081',
    // CAS et MIAM sont en français : les libellés des boutons servent de sélecteurs.
    locale: 'fr-FR',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
});
