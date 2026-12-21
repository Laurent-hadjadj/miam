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
import { PrivacyideaService } from './privacyidea.service';

function setup() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  return { service: TestBed.inject(PrivacyideaService), http: TestBed.inject(HttpTestingController) };
}

describe('PrivacyideaService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('jetons : n\'envoie que les critères renseignés', () => {
    const { service, http } = setup();
    service.getTokens({ page: 2, pagesize: 25, sortby: 'serial', sortdir: 'desc', serial: 'ab', active: false }).subscribe();

    const req = http.expectOne((r) => r.url === '/bff/privacyidea/tokens');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('pagesize')).toBe('25');
    expect(req.request.params.get('sortby')).toBe('serial');
    expect(req.request.params.get('sortdir')).toBe('desc');
    expect(req.request.params.get('serial')).toBe('ab');
    expect(req.request.params.get('active')).toBe('false');
    expect(req.request.params.has('assigned')).toBe(false);
    expect(req.request.params.has('user')).toBe(false);
    req.flush({ count: 0, page: 2, pagesize: 25, tokens: [] });
  });

  it('journal : le résultat booléen devient 0 ou 1, les champs vides sont ignorés', () => {
    const { service, http } = setup();
    service.getAudit({ page: 1, pagesize: 15, user: 'bin', success: false, serial: '' }).subscribe();

    const req = http.expectOne((r) => r.url === '/bff/privacyidea/audit');
    expect(req.request.params.get('success')).toBe('0');
    expect(req.request.params.get('user')).toBe('bin');
    expect(req.request.params.has('serial')).toBe(false);
    req.flush({ count: 0, page: 1, pagesize: 15, entries: [] });
  });

  it('défis et synthèse : simples GET du BFF', () => {
    const { service, http } = setup();
    service.getChallenges().subscribe();
    service.getSummary().subscribe();

    http.expectOne('/bff/privacyidea/challenges').flush({ count: 0, challenges: [] });
    http.expectOne('/bff/privacyidea/summary').flush({ tokens: 0, disabled: 0, unassigned: 0, challenges: 0 });
  });

  it('écritures : POST /tokens/<série>/<action> sans corps, DELETE /tokens/<série>, série encodée', () => {
    const { service, http } = setup();
    const resultat = { ok: true, serial: 'A/B', action: 'x' };
    const cas: [string, () => unknown, string, string][] = [
      ['disable', () => service.disableToken('A/B'), 'POST', '/bff/privacyidea/tokens/A%2FB/disable'],
      ['enable', () => service.enableToken('A/B'), 'POST', '/bff/privacyidea/tokens/A%2FB/enable'],
      ['reset', () => service.resetFailCount('A/B'), 'POST', '/bff/privacyidea/tokens/A%2FB/reset'],
      ['unassign', () => service.unassignToken('A/B'), 'POST', '/bff/privacyidea/tokens/A%2FB/unassign'],
      ['delete', () => service.deleteToken('A/B'), 'DELETE', '/bff/privacyidea/tokens/A%2FB'],
    ];
    for (const [, appel, methode, url] of cas) {
      (appel() as { subscribe: () => void }).subscribe();
      const req = http.expectOne(url);
      expect(req.request.method).toBe(methode);
      expect(req.request.body).toBeNull();
      req.flush(resultat);
    }
  });

  it('journal : compteurs en lecture simple', () => {
    const { service, http } = setup();
    service.getAuditSummary().subscribe();
    http.expectOne('/bff/privacyidea/audit-summary').flush({ total: 3, success: 2, failure: 1 });
  });
});
