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
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatTabsModule } from '@angular/material/tabs';

/**
 * Onglets des pages privacyIDEA (jetons, défis en cours, journal d'audit), placés AU-DESSUS du tableau comme sur
 * la page CAS (compteurs et recherche d'abord, puis onglets, puis tableau). Chaque page y insère son tableau :
 * `<app-pi-tabs> …tableau… </app-pi-tabs>`.
 *
 * Ne fait PAS : ne porte aucune donnée ; l'onglet actif vient de la route.
 */
@Component({
  selector: 'app-pi-tabs',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, MatTabsModule],
  template: `
    <nav mat-tab-nav-bar [tabPanel]="panel" aria-label="Sections privacyIDEA">
      <a mat-tab-link routerLink="/privacyidea/tokens" routerLinkActive #jetons="routerLinkActive" [active]="jetons.isActive">Jetons</a>
      <a mat-tab-link routerLink="/privacyidea/challenges" routerLinkActive #defis="routerLinkActive" [active]="defis.isActive">Défis en cours</a>
      <a mat-tab-link routerLink="/privacyidea/audit" routerLinkActive #audit="routerLinkActive" [active]="audit.isActive">Journal d'audit</a>
    </nav>
    <mat-tab-nav-panel #panel>
      <ng-content />
    </mat-tab-nav-panel>
  `,
})
export class PiTabs {}
