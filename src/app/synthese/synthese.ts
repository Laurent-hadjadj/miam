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

import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Observable, catchError, map, of } from 'rxjs';
import { GauthCredentialService } from '../core/gauth-credential.service';
import { PrivacyideaService } from '../core/privacyidea.service';
import { ModulesService } from '../core/modules.service';
import { SsoSessionService } from '../core/sso-session.service';
import { TrustedDeviceService } from '../core/trusted-device.service';

/** État d'un compteur : en cours de chargement, valeur connue ou erreur (carte isolée des autres). */
export type CompteurEtat = { statut: 'chargement' } | { statut: 'ok'; valeur: number } | { statut: 'erreur' };

/**
 * Page de synthèse, première page quand plusieurs modules sont déployés (CAS +
 * privacyIDEA) : une carte par module, avec ses compteurs, qui mène à la page de
 * gestion du module.
 *
 * Chaque compteur se charge indépendamment : l'échec d'un appel n'affiche une
 * erreur que sur son propre compteur, les autres restent utilisables. Les listes
 * servent uniquement à compter ;
 * le BFF a déjà retiré les secrets des comptes TOTP.
 */
@Component({
  selector: 'app-synthese',
  standalone: true,
  imports: [RouterLink, MatButtonModule, MatIconModule],
  templateUrl: './synthese.html',
  styleUrl: './synthese.css',
})
export class Synthese implements OnInit {
  protected readonly modules = inject(ModulesService);
  private readonly gauth = inject(GauthCredentialService);
  private readonly devices = inject(TrustedDeviceService);
  private readonly sessions = inject(SsoSessionService);
  private readonly privacyidea = inject(PrivacyideaService);

  /** Compteurs de la carte CAS. */
  protected readonly comptes = signal<CompteurEtat>({ statut: 'chargement' });
  protected readonly appareils = signal<CompteurEtat>({ statut: 'chargement' });
  protected readonly sessionsSso = signal<CompteurEtat>({ statut: 'chargement' });

  /** Compteurs de la carte privacyIDEA (un seul appel : le BFF les calcule et les garde quelques secondes). */
  protected readonly piJetons = signal<CompteurEtat>({ statut: 'chargement' });
  protected readonly piDesactives = signal<CompteurEtat>({ statut: 'chargement' });
  protected readonly piNonAssignes = signal<CompteurEtat>({ statut: 'chargement' });
  protected readonly piDefis = signal<CompteurEtat>({ statut: 'chargement' });

  ngOnInit(): void {
    this.charger(this.gauth.getAll(), this.comptes);
    this.charger(this.devices.getAll(), this.appareils);
    this.charger(this.sessions.getAll(), this.sessionsSso);
    if (this.modules.has('privacyidea')) {
      this.privacyidea.getSummary().subscribe({
        next: (resume) => {
          this.piJetons.set({ statut: 'ok', valeur: resume.tokens });
          this.piDesactives.set({ statut: 'ok', valeur: resume.disabled });
          this.piNonAssignes.set({ statut: 'ok', valeur: resume.unassigned });
          this.piDefis.set({ statut: 'ok', valeur: resume.challenges });
        },
        error: () => {
          for (const compteur of [this.piJetons, this.piDesactives, this.piNonAssignes, this.piDefis]) {
            compteur.set({ statut: 'erreur' });
          }
        },
      });
    }
  }

  /** Charge une liste et ne garde que son effectif ; une erreur ne sort pas du compteur concerné. */
  private charger(liste: Observable<unknown[]>, cible: { set(etat: CompteurEtat): void }): void {
    liste
      .pipe(
        map((elements): CompteurEtat => ({ statut: 'ok', valeur: elements.length })),
        catchError(() => of<CompteurEtat>({ statut: 'erreur' })),
      )
      .subscribe((etat) => cible.set(etat));
  }

  /** Texte lu par un lecteur d'écran pour un compteur (la valeur seule serait ambiguë). */
  protected texte(etat: CompteurEtat): string {
    if (etat.statut === 'chargement') return 'chargement en cours';
    return etat.statut === 'ok' ? String(etat.valeur) : 'indisponible';
  }
}
