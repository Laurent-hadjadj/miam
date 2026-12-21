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
 * Garde des pages privacyIDEA : le module doit être déployé (`MIAM_MODULES`). Sinon l'utilisateur est
 * renvoyé vers la gestion CAS. Comme les autres gardes, elle guide la navigation : le BFF ne monte
 * de toute façon pas les routes d'un module non déployé.
 */
export const privacyideaGuard: CanActivateFn = () => {
  const modules = inject(ModulesService);
  return modules.has('privacyidea') ? true : inject(Router).parseUrl('/cas/users');
};
