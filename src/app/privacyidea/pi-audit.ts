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
import { Component, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { Subject, debounceTime } from 'rxjs';
import { PiAuditEntry, PiAuditSummary } from '../core/privacyidea.models';
import { PiAuditQuery, PrivacyideaService } from '../core/privacyidea.service';
import { SearchBar } from '../search-bar/search-bar';

/** Filtre de résultat : correspond au paramètre `success` du BFF. */
export type PiAuditResult = 'all' | 'ok' | 'ko';

/**
 * Journal d'audit privacyIDEA (lecture seule), du plus récent au plus ancien :
 * pagination côté serveur, filtre par utilisateur (identifiant exact) et par
 * résultat. Les adresses IP et agents HTTP ne sont pas affichés : le BFF ne les
 * transmet pas.
 */
@Component({
  selector: 'app-pi-audit',
  standalone: true,
  imports: [DatePipe, MatTableModule, MatPaginatorModule, MatIconModule, MatProgressSpinnerModule, SearchBar, PiTabs],
  templateUrl: './pi-audit.html',
  styleUrl: './pi-table.css',
})
export class PiAudit implements OnInit {
  private readonly service = inject(PrivacyideaService);
  private readonly search$ = new Subject<string>();

  protected readonly columns = ['date', 'action', 'result', 'user', 'serial', 'administrator', 'info'];
  protected readonly entries = signal<PiAuditEntry[]>([]);
  protected readonly count = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(15);
  protected readonly summary = signal<PiAuditSummary | null>(null);
  private result: PiAuditResult = 'all';
  private user = '';

  constructor() {
    this.search$.pipe(debounceTime(300), takeUntilDestroyed()).subscribe((text) => {
      this.user = text.trim();
      this.pageIndex.set(0);
      this.load();
    });
  }

  ngOnInit(): void {
    this.load();
    this.service.getAuditSummary().subscribe({ next: (summary) => this.summary.set(summary), error: () => this.summary.set(null) });
  }

  /** Valeur d'une tuile : un tiret tant que le compteur n'est pas disponible. */
  protected stat(value: number | undefined): string {
    return value === undefined ? '—' : String(value);
  }

  onSearch(text: string): void {
    this.search$.next(text);
  }

  onResult(event: Event): void {
    this.result = (event.target as HTMLSelectElement).value as PiAuditResult;
    this.pageIndex.set(0);
    this.load();
  }

  onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  private load(): void {
    const query: PiAuditQuery = {
      page: this.pageIndex() + 1,
      pagesize: this.pageSize(),
      user: this.user || undefined,
      success: this.result === 'all' ? undefined : this.result === 'ok',
    };
    this.loading.set(true);
    this.error.set(null);
    this.service.getAudit(query).subscribe({
      next: (page) => {
        this.entries.set(page.entries);
        this.count.set(page.count);
        this.loading.set(false);
      },
      error: () => {
        this.entries.set([]);
        this.count.set(0);
        this.error.set("Impossible de lire le journal d'audit : privacyIDEA est indisponible ou le compte de service est refusé.");
        this.loading.set(false);
      },
    });
  }
}
