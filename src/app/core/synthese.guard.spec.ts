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

import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { ModulesService } from './modules.service';
import { syntheseGuard } from './synthese.guard';

function runGuard(hasSynthese: boolean): boolean | UrlTree {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: ModulesService, useValue: { hasSynthese } }],
  });
  return TestBed.runInInjectionContext(
    () => syntheseGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot) as boolean | UrlTree,
  );
}

describe('syntheseGuard', () => {
  it('plusieurs modules déployés : laisse passer', () => {
    expect(runGuard(true)).toBe(true);
  });

  it('CAS seul : renvoie vers la gestion CAS', () => {
    const result = runGuard(false);
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/cas/users');
  });
});
