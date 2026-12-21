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

import { Injectable } from '@angular/core';
import { MODULES } from './api-config';

/** Nom d'un module déployé (variable `MIAM_MODULES` du BFF). */
export type ModuleName = 'cas' | 'privacyidea';

/**
 * Modules déployés et page d'arrivée de l'utilisateur connecté.
 *
 * - CAS seul : l'utilisateur arrive directement sur la gestion CAS, comme en 1.x.
 * - CAS + privacyIDEA : l'utilisateur arrive sur la page de synthèse (une carte par module).
 *
 * La liste vient de `/env.js` (publique, non secrète) : elle ne sert qu'à guider la navigation,
 * le BFF ne monte de toute façon que les modules actifs.
 */
@Injectable({ providedIn: 'root' })
export class ModulesService {
  /** Modules actifs ; `cas` en fait toujours partie. */
  readonly modules: readonly ModuleName[] = MODULES;

  /** Vrai si le module est déployé. */
  has(name: ModuleName): boolean {
    return this.modules.includes(name);
  }

  /** Vrai quand plusieurs modules sont actifs : la page de synthèse a alors un intérêt. */
  get hasSynthese(): boolean {
    return this.modules.length > 1;
  }

  /** Page d'arrivée après la connexion : synthèse si plusieurs modules, sinon gestion CAS. */
  landingUrl(): string {
    return this.hasSynthese ? '/synthese' : '/cas/users';
  }
}
