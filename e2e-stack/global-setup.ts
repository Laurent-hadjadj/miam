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

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Avant la suite : remet les comptes TOTP de test à l'état documenté
 * (`amorcer-totp.sh`), car les tests en suppriment un (`paul.durand`) et un
 * essai manuel a pu en modifier d'autres. Si Docker ou `bash` sont
 * indisponibles, la suite continue : le test de suppression se saute alors de
 * lui-même.
 *
 * Ne fait PAS : ne touche qu'aux comptes listés dans
 * `docker/environnement-test/amorcer-totp.sh`.
 */
export default function remettreComptesDeTest(): void {
  try {
    execFileSync('bash', ['amorcer-totp.sh'], { cwd: resolve(__dirname, '..', 'docker', 'environnement-test'), stdio: 'pipe', timeout: 60_000 });
  } catch {
    console.warn('[e2e-stack] comptes de test non réinitialisés (bash ou docker indisponible) : lancer docker/environnement-test/amorcer-totp.sh');
  }
}
