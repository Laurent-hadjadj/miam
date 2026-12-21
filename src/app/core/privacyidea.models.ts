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

/** Jeton privacyIDEA tel que renvoyé par le BFF (liste blanche : ni graine, ni données brutes). */
export interface PiToken {
  serial: string;
  /** Type de jeton (`totp`, `hotp`…). */
  type: string;
  active: boolean;
  revoked: boolean;
  locked: boolean;
  failCount: number;
  maxFail: number;
  count: number;
  description: string;
  /** Vide si le jeton n'est pas assigné. */
  username: string;
  userRealm: string;
  rolloutState: string;
  /** Dates ISO 8601 UTC, `null` si privacyIDEA ne les fournit pas. */
  createdAt: string | null;
  assignedAt: string | null;
  lastAuthAt: string | null;
}

/** Page de jetons : `count` est le total après filtres, pas la taille de la page. */
export interface PiTokensPage {
  count: number;
  page: number;
  pagesize: number;
  tokens: PiToken[];
}

/** Colonnes de tri acceptées par le BFF pour les jetons. */
export type PiTokenSortColumn = 'serial' | 'tokentype' | 'username' | 'active' | 'failcount' | 'description';

/** Entrée du journal d'audit privacyIDEA (sans adresse IP ni agent HTTP). */
export interface PiAuditEntry {
  id: number;
  date: string | null;
  action: string;
  success: boolean;
  administrator: string;
  user: string;
  realm: string;
  serial: string;
  tokenType: string;
  info: string;
}

export interface PiAuditPage {
  count: number;
  page: number;
  pagesize: number;
  entries: PiAuditEntry[];
}

/** Défi en cours (contrat à confirmer sur une instance réelle). */
export interface PiChallenge {
  serial: string;
  transactionId: string;
  createdAt: string | null;
  expiresAt: string | null;
  receivedCount: number;
  otpValid: boolean;
}

export interface PiChallenges {
  count: number;
  challenges: PiChallenge[];
}

/** Compteurs de la carte privacyIDEA de la synthèse. */
export interface PiSummary {
  tokens: number;
  disabled: number;
  unassigned: number;
  challenges: number;
}

/** Compteurs du journal d'audit privacyIDEA. */
export interface PiAuditSummary {
  total: number;
  success: number;
  failure: number;
}

/** Réponse du BFF à une action sur un jeton. */
export interface PiActionResult {
  ok: true;
  serial: string;
  action: string;
}
