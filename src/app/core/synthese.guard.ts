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

import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ModulesService } from './modules.service';

/**
 * Garde de la page de synthèse : elle n'a de sens que si plusieurs modules sont déployés.
 * Avec CAS seul, la route renvoie vers la gestion CAS (page d'arrivée de la 1.x).
 * Comme les autres gardes, elle guide seulement la navigation : aucune donnée n'en dépend.
 */
export const syntheseGuard: CanActivateFn = () => {
  const modules = inject(ModulesService);
  return modules.hasSynthese ? true : inject(Router).parseUrl('/cas/users');
};
