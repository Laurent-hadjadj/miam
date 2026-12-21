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

import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { PREFIX_URL } from './api-config';
import { PiActionResult, PiAuditPage, PiAuditSummary, PiChallenges, PiSummary, PiTokenSortColumn, PiTokensPage } from './privacyidea.models';

/** Critères de la liste des jetons ; les champs absents ou vides ne sont pas envoyés. */
export interface PiTokenQuery {
  page: number;
  pagesize: number;
  sortby?: PiTokenSortColumn;
  sortdir?: 'asc' | 'desc';
  /** Recherche « contient » sur le numéro de série. */
  serial?: string;
  /** Identifiant exact de l'utilisateur. */
  user?: string;
  active?: boolean;
  assigned?: boolean;
}

/** Critères du journal d'audit. */
export interface PiAuditQuery {
  page: number;
  pagesize: number;
  user?: string;
  serial?: string;
  action?: string;
  success?: boolean;
}

/**
 * Lecture des données privacyIDEA via le BFF (`/bff/privacyidea/*`, lecture seule). Le navigateur ne
 * contacte jamais privacyIDEA : l'authentification du compte de service reste côté serveur.
 */
@Injectable({ providedIn: 'root' })
export class PrivacyideaService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${PREFIX_URL}/bff/privacyidea`;

  getSummary(): Observable<PiSummary> {
    return this.http.get<PiSummary>(`${this.baseUrl}/summary`);
  }

  getAuditSummary(): Observable<PiAuditSummary> {
    return this.http.get<PiAuditSummary>(`${this.baseUrl}/audit-summary`);
  }

  /** Désactive un jeton (il ne valide plus aucune authentification). Réservé au profil administrateur. */
  disableToken(serial: string): Observable<PiActionResult> {
    return this.http.post<PiActionResult>(this.tokenUrl(serial, 'disable'), null);
  }

  enableToken(serial: string): Observable<PiActionResult> {
    return this.http.post<PiActionResult>(this.tokenUrl(serial, 'enable'), null);
  }

  /** Remet à zéro le compteur d'échecs d'un jeton (le débloque s'il était verrouillé par des échecs). */
  resetFailCount(serial: string): Observable<PiActionResult> {
    return this.http.post<PiActionResult>(this.tokenUrl(serial, 'reset'), null);
  }

  /** Retire l'assignation du jeton à son utilisateur ; le jeton reste dans privacyIDEA. */
  unassignToken(serial: string): Observable<PiActionResult> {
    return this.http.post<PiActionResult>(this.tokenUrl(serial, 'unassign'), null);
  }

  /** Supprime définitivement le jeton. */
  deleteToken(serial: string): Observable<PiActionResult> {
    return this.http.delete<PiActionResult>(this.tokenUrl(serial));
  }

  private tokenUrl(serial: string, action?: string): string {
    return `${this.baseUrl}/tokens/${encodeURIComponent(serial)}` + (action ? `/${action}` : '');
  }

  getTokens(query: PiTokenQuery): Observable<PiTokensPage> {
    return this.http.get<PiTokensPage>(`${this.baseUrl}/tokens`, { params: toParams({ ...query }) });
  }

  getChallenges(): Observable<PiChallenges> {
    return this.http.get<PiChallenges>(`${this.baseUrl}/challenges`);
  }

  getAudit(query: PiAuditQuery): Observable<PiAuditPage> {
    const { success, ...rest } = query;
    let successParam: number | undefined;
    if (success !== undefined) {
      successParam = success ? 1 : 0;
    }
    return this.http.get<PiAuditPage>(`${this.baseUrl}/audit`, {
      params: toParams({ ...rest, success: successParam }),
    });
  }
}

/** Construit les paramètres de requête en ignorant les valeurs absentes ou vides. */
function toParams(values: Record<string, string | number | boolean | undefined>): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') {
      params = params.set(key, String(value));
    }
  }
  return params;
}
