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
import { PiAudit } from './pi-audit';

const ENTREE = {
  id: 3, date: '2026-12-14T16:02:11.494Z', action: 'POST /validate/check', success: false, administrator: '',
  user: 'daemon', realm: 'utilisateurs', serial: 'TOTP0001', tokenType: 'totp', info: 'wrong otp value',
};

function setup(summary: object | 'erreur' = { total: 4690, success: 4530, failure: 160 }) {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(PiAudit);
  fixture.detectChanges();
  const summaryReq = http.expectOne('/bff/privacyidea/audit-summary');
  if (summary === 'erreur') summaryReq.flush('boom', { status: 502, statusText: 'Bad Gateway' });
  else summaryReq.flush(summary);
  fixture.detectChanges();
  const auditReq = () => http.expectOne((r) => r.url === '/bff/privacyidea/audit');
  return { fixture, http, auditReq, el: fixture.nativeElement as HTMLElement, cmp: fixture.componentInstance as unknown as Record<string, any> };
}

describe('PiAudit', () => {
  it('affiche les compteurs Succès et Échecs, les échecs en alerte visuelle', () => {
    const { el, auditReq } = setup();
    auditReq().flush({ count: 0, page: 1, pagesize: 15, entries: [] });
    const tuiles = Array.from(el.querySelectorAll('.stat-tile'));
    expect(tuiles.map((tuile) => [tuile.querySelector('.stat-value')?.textContent?.trim(), tuile.querySelector('.stat-label')?.textContent?.trim()])).toEqual([['4690', 'Entrées au journal'], ['4530', 'Succès'], ['160', 'Échecs']]);
    expect(tuiles[2].classList.contains('warning')).toBe(true);
    expect(tuiles[1].classList.contains('warning')).toBe(false);
  });

  it('aucun échec : pas d\'alerte visuelle', () => {
    const { el, auditReq } = setup({ total: 5, success: 5, failure: 0 });
    auditReq().flush({ count: 0, page: 1, pagesize: 15, entries: [] });
    expect(el.querySelectorAll('.stat-tile.warning').length).toBe(0);
  });

  it('compteurs indisponibles : un tiret', () => {
    const { el, auditReq } = setup('erreur');
    auditReq().flush({ count: 0, page: 1, pagesize: 15, entries: [] });
    expect(el.querySelector('.stat-value')?.textContent?.trim()).toBe('—');
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
  });

  it('affiche les entrées avec leur résultat en texte (pas seulement en couleur)', () => {
    const { fixture, auditReq, el } = setup();
    auditReq().flush({ count: 2, page: 1, pagesize: 15, entries: [ENTREE, { ...ENTREE, id: 2, success: true, info: '' }] });
    fixture.detectChanges();

    const lignes = el.querySelectorAll('tr[mat-row]');
    expect(lignes.length).toBe(2);
    expect(lignes[0].textContent).toContain('Échec');
    expect(lignes[0].textContent).toContain('wrong otp value');
    expect(lignes[1].textContent).toContain('Réussi');
  });

  it('erreur amont : message annoncé', () => {
    const { fixture, auditReq, el } = setup();
    auditReq().flush('boom', { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('journal d\'audit');
  });

  it('filtre par résultat : 0 pour les échecs, 1 pour les réussis', () => {
    const { auditReq, cmp } = setup();
    auditReq().flush({ count: 0, page: 1, pagesize: 15, entries: [] });

    cmp['onResult']({ target: { value: 'ko' } } as unknown as Event);
    let req = auditReq();
    expect(req.request.params.get('success')).toBe('0');
    req.flush({ count: 0, page: 1, pagesize: 15, entries: [] });

    cmp['onResult']({ target: { value: 'ok' } } as unknown as Event);
    req = auditReq();
    expect(req.request.params.get('success')).toBe('1');
    req.flush({ count: 0, page: 1, pagesize: 15, entries: [] });
  });

  it('filtre par utilisateur : une requête après la pause de saisie, retour à la première page', () => {
    vi.useFakeTimers();
    const { auditReq, cmp } = setup();
    auditReq().flush({ count: 0, page: 1, pagesize: 15, entries: [] });
    cmp['pageIndex'].set(3);

    cmp['onSearch'](' bin ');
    vi.advanceTimersByTime(301);

    const req = auditReq();
    expect(req.request.params.get('user')).toBe('bin');
    expect(req.request.params.get('page')).toBe('1');
    req.flush({ count: 0, page: 1, pagesize: 15, entries: [] });
  });

  it('interface : le filtre de résultat, la saisie et la pagination déclenchent une lecture', () => {
    vi.useFakeTimers();
    const { fixture, auditReq, el } = setup();
    auditReq().flush({ count: 100, page: 1, pagesize: 15, entries: [ENTREE] });
    fixture.detectChanges();

    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = 'ko';
    select.dispatchEvent(new Event('change'));
    let req = auditReq();
    expect(req.request.params.get('success')).toBe('0');
    req.flush({ count: 100, page: 1, pagesize: 15, entries: [ENTREE] });
    fixture.detectChanges();

    const champ = el.querySelector('input[type="search"]') as HTMLInputElement;
    champ.value = 'daemon';
    champ.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(301);
    req = auditReq();
    expect(req.request.params.get('user')).toBe('daemon');
    req.flush({ count: 100, page: 1, pagesize: 15, entries: [ENTREE] });
    fixture.detectChanges();

    (el.querySelector('.mat-mdc-paginator-navigation-next') as HTMLElement).click();
    req = auditReq();
    expect(req.request.params.get('page')).toBe('2');
    req.flush({ count: 100, page: 2, pagesize: 15, entries: [ENTREE] });
  });

  it('la pagination transmet la page et la taille demandées', () => {
    const { auditReq, cmp } = setup();
    auditReq().flush({ count: 100, page: 1, pagesize: 15, entries: [] });

    cmp['onPage']({ pageIndex: 1, pageSize: 50, length: 100 });
    const req = auditReq();
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('pagesize')).toBe('50');
    req.flush({ count: 100, page: 2, pagesize: 50, entries: [] });
  });
});
