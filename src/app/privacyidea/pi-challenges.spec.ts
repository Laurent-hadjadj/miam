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
import { provideRouter } from '@angular/router';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PiChallengesPage } from './pi-challenges';

function setup() {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(PiChallengesPage);
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

describe('PiChallengesPage', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('affiche les défis en cours', () => {
    const { fixture, http, el } = setup();
    http.expectOne('/bff/privacyidea/challenges').flush({
      count: 1,
      challenges: [{ serial: 'TOTP0001', transactionId: '0123456789', createdAt: '2026-12-14T16:10:00.000Z', expiresAt: '2026-12-14T16:12:00.000Z', receivedCount: 1, otpValid: false }],
    });
    fixture.detectChanges();

    const ligne = el.querySelector('tr[mat-row]');
    expect(ligne?.textContent).toContain('TOTP0001');
    expect(ligne?.textContent).toContain('0123456789');
  });

  it('aucun défi : message explicite', () => {
    const { fixture, http, el } = setup();
    http.expectOne('/bff/privacyidea/challenges').flush({ count: 0, challenges: [] });
    fixture.detectChanges();

    expect(el.querySelector('.empty-message')?.textContent).toContain('Aucun défi');
  });

  it('erreur amont : message annoncé', () => {
    const { fixture, http, el } = setup();
    http.expectOne('/bff/privacyidea/challenges').flush('boom', { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('défis en cours');
  });
});
