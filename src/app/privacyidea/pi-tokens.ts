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

import { PiTabs } from './pi-tabs';
import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Observable, Subject, debounceTime, filter, switchMap } from 'rxjs';
import { CasAuthService } from '../core/cas-auth.service';
import { ConfirmService } from '../core/confirm.service';
import { NotificationService } from '../core/notification.service';
import { PiActionResult, PiSummary, PiToken, PiTokenSortColumn } from '../core/privacyidea.models';
import { PiTokenQuery, PrivacyideaService } from '../core/privacyidea.service';
import { SearchBar } from '../search-bar/search-bar';

/** Filtre de statut : correspond aux paramètres `active` et `assigned` du BFF. */
export type PiTokenStatus = 'all' | 'active' | 'disabled' | 'unassigned';

/**
 * Liste des jetons privacyIDEA (lecture seule) : pagination, tri et recherche
 * par numéro de série traités côté serveur, filtre de statut. Aucun secret n'est
 * reçu : le BFF ne renvoie qu'une liste blanche.
 */
@Component({
  selector: 'app-pi-tokens',
  standalone: true,
  imports: [DatePipe, MatTableModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule, SearchBar, PiTabs],
  templateUrl: './pi-tokens.html',
  styleUrl: './pi-table.css',
})
export class PiTokens implements OnInit {
  private readonly service = inject(PrivacyideaService);
  private readonly confirmService = inject(ConfirmService);
  private readonly notifications = inject(NotificationService);
  private readonly search$ = new Subject<string>();

  /** Les actions d'écriture sont réservées au profil administrateur (le BFF le contrôle aussi : 403 sinon). */
  protected readonly isAdmin = inject(CasAuthService).isAdmin;
  private readonly baseColumns = ['serial', 'type', 'username', 'description', 'status', 'failCount', 'createdAt'];
  protected readonly columns = computed(() => (this.isAdmin() ? [...this.baseColumns, 'actions'] : this.baseColumns));
  protected readonly tokens = signal<PiToken[]>([]);
  protected readonly count = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(15);
  protected readonly sort = signal<{ column: PiTokenSortColumn; direction: 'asc' | 'desc' } | null>(null);
  protected readonly status = signal<PiTokenStatus>('all');
  protected readonly summary = signal<PiSummary | null>(null);
  private serial = '';

  constructor() {
    // Une requête par pause de saisie, pas une par frappe.
    this.search$.pipe(debounceTime(300), takeUntilDestroyed()).subscribe((text) => {
      this.serial = text.trim();
      this.pageIndex.set(0);
      this.load();
    });
  }

  ngOnInit(): void {
    this.load();
    // Les compteurs sont indépendants de la liste : leur échec ne bloque rien, ils affichent un tiret.
    this.loadSummary();
  }

  /** Valeur d'une tuile : un tiret tant que le compteur n'est pas disponible. */
  protected stat(value: number | undefined): string {
    return value === undefined ? '—' : String(value);
  }

  onSearch(text: string): void {
    this.search$.next(text);
  }

  onStatus(event: Event): void {
    this.status.set((event.target as HTMLSelectElement).value as PiTokenStatus);
    this.pageIndex.set(0);
    this.load();
  }

  onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  /** Premier clic : croissant ; deuxième : décroissant ; troisième : plus de tri. Revient à la première page. */
  toggleSort(column: PiTokenSortColumn): void {
    const current = this.sort();
    if (current?.column !== column) {
      this.sort.set({ column, direction: 'asc' });
    } else if (current.direction === 'asc') {
      this.sort.set({ column, direction: 'desc' });
    } else {
      this.sort.set(null);
    }
    this.pageIndex.set(0);
    this.load();
  }

  protected ariaSort(column: PiTokenSortColumn): 'ascending' | 'descending' | 'none' {
    const current = this.sort();
    if (current?.column !== column) return 'none';
    return current.direction === 'asc' ? 'ascending' : 'descending';
  }

  protected sortIcon(column: PiTokenSortColumn): string {
    const current = this.sort();
    if (current?.column !== column) return 'unfold_more';
    return current.direction === 'asc' ? 'arrow_upward' : 'arrow_downward';
  }

  /** Désactive ou réactive le jeton, après confirmation. */
  toggleActive(token: PiToken): void {
    const disable = token.active;
    this.run(
      {
        title: disable ? 'Désactiver le jeton' : 'Activer le jeton',
        message: disable
          ? `Désactiver le jeton ${token.serial}${this.owner(token)} ? Il ne validera plus aucune authentification tant qu'il ne sera pas réactivé.`
          : `Réactiver le jeton ${token.serial}${this.owner(token)} ?`,
        confirmLabel: disable ? 'Désactiver' : 'Activer',
        confirmEmoji: disable ? '⏸️' : '▶️',
      },
      () => (disable ? this.service.disableToken(token.serial) : this.service.enableToken(token.serial)),
      disable ? `Jeton ${token.serial} désactivé.` : `Jeton ${token.serial} activé.`,
    );
  }

  /** Remet à zéro le compteur d'échecs du jeton, après confirmation. */
  resetFailCount(token: PiToken): void {
    this.run(
      {
        title: "Remettre le compteur d'échecs à zéro",
        message: `Remettre à zéro le compteur d'échecs du jeton ${token.serial}${this.owner(token)} (${token.failCount} sur ${token.maxFail}) ?`,
        confirmLabel: 'Remettre à zéro',
        confirmEmoji: '↺',
      },
      () => this.service.resetFailCount(token.serial),
      `Compteur d'échecs du jeton ${token.serial} remis à zéro.`,
    );
  }

  /** Retire l'assignation du jeton à son utilisateur, après confirmation. */
  unassign(token: PiToken): void {
    this.run(
      {
        title: "Retirer l'assignation du jeton",
        message: `Retirer l'assignation du jeton ${token.serial}${this.owner(token)} ? Le jeton reste dans privacyIDEA, sans utilisateur.`,
        confirmLabel: "Retirer l'assignation",
        confirmEmoji: '🔗',
      },
      () => this.service.unassignToken(token.serial),
      `Assignation du jeton ${token.serial} retirée.`,
    );
  }

  /** Supprime définitivement le jeton, après confirmation. */
  deleteToken(token: PiToken): void {
    this.run(
      {
        title: 'Supprimer le jeton',
        message: `Supprimer définitivement le jeton ${token.serial}${this.owner(token)} ? Cette action est irréversible.`,
        confirmLabel: 'Supprimer',
        confirmEmoji: '🗑️',
      },
      () => this.service.deleteToken(token.serial),
      `Jeton ${token.serial} supprimé.`,
    );
  }

  /** « (utilisateur) » pour les messages, vide si le jeton n'est pas assigné. */
  private owner(token: PiToken): string {
    return token.username ? ` (${token.username})` : '';
  }

  /** Confirmation, appel du BFF, notification, puis rechargement de la liste et des compteurs. */
  private run(dialog: Parameters<ConfirmService['ask']>[0], call: () => Observable<PiActionResult>, success: string): void {
    this.confirmService
      .ask(dialog)
      .pipe(
        filter(Boolean),
        switchMap(() => call()),
      )
      .subscribe({
        next: () => {
          this.notifications.show(success);
          this.load();
          this.loadSummary();
        },
        error: (err: { status?: number }) => {
          let message: string;
          if (err.status === 403) {
            message = 'Action refusée : le profil administrateur est requis.';
          } else if (err.status === 404) {
            message = 'Jeton introuvable : il a peut-être déjà été supprimé.';
          } else {
            message = "Échec de l'action : privacyIDEA est indisponible ou a refusé la demande.";
          }
          this.notifications.show(message);
        },
      });
  }

  private loadSummary(): void {
    this.service.getSummary().subscribe({ next: (summary) => this.summary.set(summary), error: () => this.summary.set(null) });
  }

  private load(): void {
    const status = this.status();
    const sort = this.sort();
    let active: boolean | undefined;
    if (status === 'active') {
      active = true;
    } else if (status === 'disabled') {
      active = false;
    }
    const query: PiTokenQuery = {
      page: this.pageIndex() + 1,
      pagesize: this.pageSize(),
      sortby: sort?.column,
      sortdir: sort?.direction,
      serial: this.serial || undefined,
      active,
      assigned: status === 'unassigned' ? false : undefined,
    };
    this.loading.set(true);
    this.error.set(null);
    this.service.getTokens(query).subscribe({
      next: (page) => {
        this.tokens.set(page.tokens);
        this.count.set(page.count);
        this.loading.set(false);
      },
      error: () => {
        this.tokens.set([]);
        this.count.set(0);
        this.error.set('Impossible de lire les jetons : privacyIDEA est indisponible ou le compte de service est refusé.');
        this.loading.set(false);
      },
    });
  }
}
