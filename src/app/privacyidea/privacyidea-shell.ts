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
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatTabsModule } from '@angular/material/tabs';

/**
 * Cadre des pages privacyIDEA : une barre d'onglets (jetons, défis en cours,
 * journal d'audit) au-dessus de la page routée. Le contenu est en lecture seule :
 * MIAM n'écrit rien dans privacyIDEA à ce stade.
 */
@Component({
  selector: 'app-privacyidea-shell',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, MatTabsModule],
  template: `
    <div class="pi-shell">
      <h1 class="visually-hidden">privacyIDEA : jetons, défis en cours et journal d'audit</h1>
      <nav mat-tab-nav-bar [tabPanel]="panel" [mat-stretch-tabs]="false" mat-align-tabs="start" aria-label="Sections privacyIDEA">
        <a mat-tab-link routerLink="tokens" routerLinkActive #jetons="routerLinkActive" [active]="jetons.isActive">Jetons</a>
        <a mat-tab-link routerLink="challenges" routerLinkActive #defis="routerLinkActive" [active]="defis.isActive">Défis en cours</a>
        <a mat-tab-link routerLink="audit" routerLinkActive #audit="routerLinkActive" [active]="audit.isActive">Journal d'audit</a>
      </nav>
      <mat-tab-nav-panel #panel>
        <router-outlet></router-outlet>
      </mat-tab-nav-panel>
    </div>
  `,
})
export class PrivacyideaShell {}
