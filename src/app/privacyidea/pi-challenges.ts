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
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { PiChallenge } from '../core/privacyidea.models';
import { PrivacyideaService } from '../core/privacyidea.service';

/** Défis en cours (lecture seule) : authentifications en deux temps non
 * terminées. */
@Component({
  selector: 'app-pi-challenges',
  standalone: true,
  imports: [DatePipe, MatTableModule, MatIconModule, MatProgressSpinnerModule, PiTabs],
  templateUrl: './pi-challenges.html',
  styleUrl: './pi-table.css',
})
export class PiChallengesPage implements OnInit {
  private readonly service = inject(PrivacyideaService);

  protected readonly columns = ['serial', 'transactionId', 'createdAt', 'expiresAt', 'receivedCount'];
  protected readonly challenges = signal<PiChallenge[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.loading.set(true);
    this.service.getChallenges().subscribe({
      next: (result) => {
        this.challenges.set(result.challenges);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Impossible de lire les défis en cours : privacyIDEA est indisponible ou le compte de service est refusé.');
        this.loading.set(false);
      },
    });
  }
}
