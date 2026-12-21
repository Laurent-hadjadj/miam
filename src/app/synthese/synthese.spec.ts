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
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ModulesService } from '../core/modules.service';
import { Synthese } from './synthese';

function setup(modules: string[] = ['cas']) {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  Object.defineProperty(TestBed.inject(ModulesService), 'modules', { value: modules });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(Synthese);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const texte = (id: string) => el.querySelector(`[data-testid="${id}"]`)?.textContent?.trim();
  return { fixture, http, el, texte };
}

describe('Synthese', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('affiche les compteurs CAS (comptes TOTP, appareils de confiance, sessions SSO)', () => {
    const { fixture, http, texte } = setup();
    expect(texte('compteur-cas-comptes')).toBe('chargement en cours');

    http.expectOne('/api/gauthCredentialRepository').flush([{ username: 'a' }, { username: 'b' }, { username: 'c' }]);
    http.expectOne((r) => r.url.startsWith('/api/multifactorTrustedDevices')).flush([{ id: 1 }]);
    http.expectOne((r) => r.url.startsWith('/api/ssoSessions')).flush({ activeSsoSessions: [] });
    fixture.detectChanges();

    expect(texte('compteur-cas-comptes')).toBe('3');
    expect(texte('compteur-cas-appareils')).toBe('1');
  });

  it('un compteur en erreur n\'empêche pas les autres de s\'afficher', () => {
    const { fixture, http, texte } = setup();

    http.expectOne('/api/gauthCredentialRepository').flush('boom', { status: 502, statusText: 'Bad Gateway' });
    http.expectOne((r) => r.url.startsWith('/api/multifactorTrustedDevices')).flush([{ id: 1 }, { id: 2 }]);
    http.expectOne((r) => r.url.startsWith('/api/ssoSessions')).flush({ activeSsoSessions: [] });
    fixture.detectChanges();

    expect(texte('compteur-cas-comptes')).toBe('indisponible');
    expect(texte('compteur-cas-appareils')).toBe('2');
  });

  it('carte privacyIDEA : affiche les compteurs du résumé et propose d\'ouvrir la gestion', () => {
    const { fixture, http, el, texte } = setup(['cas', 'privacyidea']);
    http.expectOne('/bff/privacyidea/summary').flush({ tokens: 12, disabled: 2, unassigned: 3, challenges: 1 });
    http.match((r) => r.url.startsWith('/api')).forEach((r) => r.flush([]));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="ouvrir-cas"]')?.getAttribute('href')).toBe('/cas/users');
    expect(el.querySelector('[data-testid="ouvrir-privacyidea"]')?.getAttribute('href')).toBe('/privacyidea/tokens');
    expect(texte('compteur-pi-jetons')).toBe('12');
    expect(texte('compteur-pi-desactives')).toBe('2');
    expect(texte('compteur-pi-non-assignes')).toBe('3');
    expect(texte('compteur-pi-defis')).toBe('1');
  });

  it('privacyIDEA indisponible : ses compteurs passent en erreur, ceux de CAS restent affichés', () => {
    const { fixture, http, texte } = setup(['cas', 'privacyidea']);
    http.expectOne('/bff/privacyidea/summary').flush('boom', { status: 502, statusText: 'Bad Gateway' });
    http.expectOne('/api/gauthCredentialRepository').flush([{ username: 'a' }]);
    http.match((r) => r.url.startsWith('/api')).forEach((r) => r.flush([]));
    fixture.detectChanges();

    expect(texte('compteur-pi-jetons')).toBe('indisponible');
    expect(texte('compteur-pi-defis')).toBe('indisponible');
    expect(texte('compteur-cas-comptes')).toBe('1');
  });

  it('CAS seul : aucune carte privacyIDEA', () => {
    const { fixture, http, el } = setup(['cas']);
    http.match(() => true).forEach((r) => r.flush([]));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="ouvrir-privacyidea"]')).toBeNull();
    http.expectNone('/bff/privacyidea/summary');
  });
});
