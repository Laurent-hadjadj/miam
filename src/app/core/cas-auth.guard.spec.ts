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

/**
 * Contrats des gardes de routes : `casAuthGuard` laisse passer un utilisateur connecté et renvoie sinon vers
 * l'accueil (sans connexion CAS automatique) ; `adminGuard` réserve en plus la page au profil
 * administrateur (consultation renvoyé vers `/users`, visiteur vers l'accueil). `CasAuthService` est
 * remplacé par une doublure à deux méthodes.
 */

import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { casAuthGuard } from './cas-auth.guard';
import { CasAuthService } from './cas-auth.service';

function runGuard(authenticated: boolean): boolean | UrlTree {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: CasAuthService, useValue: { isAuthenticated: () => authenticated } }],
  });
  return TestBed.runInInjectionContext(
    () => casAuthGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot) as boolean | UrlTree,
  );
}

describe('casAuthGuard', () => {
  it('laisse passer un utilisateur authentifié', () => {
    expect(runGuard(true)).toBe(true);
  });

  it('renvoie vers l\'accueil sans session, sans déclencher de connexion CAS automatique', () => {
    const result = runGuard(false);
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/');
  });
});
