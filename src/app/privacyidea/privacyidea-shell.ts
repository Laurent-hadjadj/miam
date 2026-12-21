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

import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/**
 * Cadre des pages privacyIDEA : le titre de la page et la page routée. Les onglets (jetons, défis en cours,
 * journal d'audit) sont dans chaque page, au-dessus du tableau (voir `PiTabs`), comme sur la page CAS.
 */
@Component({
  selector: 'app-privacyidea-shell',
  standalone: true,
  imports: [RouterOutlet],
  template: `
    <div class="pi-shell">
      <h1 class="visually-hidden">privacyIDEA : jetons, défis en cours et journal d'audit</h1>
      <router-outlet></router-outlet>
    </div>
  `,
})
export class PrivacyideaShell {}
