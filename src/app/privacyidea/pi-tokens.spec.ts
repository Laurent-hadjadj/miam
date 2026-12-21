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
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { ConfirmService } from '../core/confirm.service';
import { NotificationService } from '../core/notification.service';
import { PiTokens } from './pi-tokens';

const JETON = {
  serial: 'TOTP0001', type: 'totp', active: true, revoked: false, locked: false, failCount: 1, maxFail: 10, count: 0,
  description: 'Poste', username: 'daemon', userRealm: 'utilisateurs', rolloutState: '',
  createdAt: '2026-12-14T16:01:52.000Z', assignedAt: null, lastAuthAt: null,
};

function setup(summary: object | 'erreur' = { tokens: 9, disabled: 2, unassigned: 3, challenges: 1 }) {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(PiTokens);
  fixture.detectChanges();
  const summaryReq = http.expectOne('/bff/privacyidea/summary');
  if (summary === 'erreur') summaryReq.flush('boom', { status: 502, statusText: 'Bad Gateway' });
  else summaryReq.flush(summary);
  fixture.detectChanges();
  const tokensReq = () => http.expectOne((r) => r.url === '/bff/privacyidea/tokens');
  return { fixture, http, tokensReq, el: fixture.nativeElement as HTMLElement, cmp: fixture.componentInstance as unknown as Record<string, any> };
}

describe('PiTokens', () => {
  it('affiche les compteurs (jetons, désactivés, non assignés, défis)', () => {
    const { el, tokensReq } = setup();
    tokensReq().flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
    const valeurs = Array.from(el.querySelectorAll('.stat-tile')).map((tuile) => [tuile.querySelector('.stat-value')?.textContent?.trim(), tuile.querySelector('.stat-label')?.textContent?.trim()]);
    expect(valeurs).toEqual([['9', 'Jetons'], ['2', 'Jetons désactivés'], ['3', 'Jetons non assignés'], ['1', 'Défis en cours']]);
  });

  it('les onglets sont placés entre la recherche et le tableau, comme sur la page CAS', () => {
    const { el, tokensReq } = setup();
    tokensReq().flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
    const compteurs = el.querySelector('.stats-row') as HTMLElement;
    const recherche = el.querySelector('.toolbar-filters') as HTMLElement;
    const onglets = el.querySelector('nav[aria-label="Sections privacyIDEA"]') as HTMLElement;
    const tableau = el.querySelector('table.data-table') as HTMLElement;
    const apres = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(apres(compteurs, onglets)).toBe(true);
    expect(apres(recherche, onglets)).toBe(true);
    expect(apres(onglets, tableau)).toBe(true);
    expect(Array.from(onglets.querySelectorAll('a')).map((l) => l.textContent?.trim())).toEqual(['Jetons', 'Défis en cours', "Journal d'audit"]);
  });

  it('compteurs indisponibles : un tiret, sans bloquer la liste', () => {
    const { el, tokensReq } = setup('erreur');
    tokensReq().flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
    expect(el.querySelector('.stat-value')?.textContent?.trim()).toBe('—');
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
  });

  it('charge la première page et affiche les jetons avec leur statut', () => {
    const { fixture, tokensReq, el } = setup();
    const req = tokensReq();
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.get('pagesize')).toBe('15');
    req.flush({ count: 2, page: 1, pagesize: 15, tokens: [JETON, { ...JETON, serial: 'TOTP0002', username: '', active: false }] });
    fixture.detectChanges();

    const lignes = el.querySelectorAll('tr[mat-row]');
    expect(lignes.length).toBe(2);
    expect(lignes[0].textContent).toContain('TOTP0001');
    expect(lignes[0].textContent).toContain('Actif');
    expect(lignes[0].textContent).toContain('1 / 10');
    expect(lignes[1].textContent).toContain('Non assigné');
    expect(lignes[1].textContent).toContain('Désactivé');
  });

  it('privacyIDEA indisponible : message d\'erreur annoncé, liste vide', () => {
    const { fixture, tokensReq, el } = setup();
    tokensReq().flush('boom', { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('privacyIDEA est indisponible');
    expect(el.querySelectorAll('tr[mat-row]').length).toBe(0);
  });

  it('aucun résultat : message explicite', () => {
    const { fixture, tokensReq, el } = setup();
    tokensReq().flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
    fixture.detectChanges();

    expect(el.querySelector('.empty-message')?.textContent).toContain('Aucun jeton');
  });

  it('tri : croissant, décroissant, puis aucun, et retour à la première page', () => {
    const { fixture, http, tokensReq, cmp } = setup();
    tokensReq().flush({ count: 40, page: 1, pagesize: 15, tokens: [] });
    cmp['pageIndex'].set(2);

    cmp['toggleSort']('serial');
    let req = tokensReq();
    expect(req.request.params.get('sortby')).toBe('serial');
    expect(req.request.params.get('sortdir')).toBe('asc');
    expect(req.request.params.get('page')).toBe('1');
    expect(cmp['ariaSort']('serial')).toBe('ascending');
    req.flush({ count: 0, page: 1, pagesize: 15, tokens: [] });

    cmp['toggleSort']('serial');
    req = tokensReq();
    expect(req.request.params.get('sortdir')).toBe('desc');
    expect(cmp['ariaSort']('serial')).toBe('descending');
    req.flush({ count: 0, page: 1, pagesize: 15, tokens: [] });

    cmp['toggleSort']('serial');
    req = tokensReq();
    expect(req.request.params.has('sortby')).toBe(false);
    expect(cmp['ariaSort']('serial')).toBe('none');
    req.flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
    fixture.detectChanges();
    http.verify();
  });

  it('recherche : une seule requête après la pause de saisie, série transmise, retour à la première page', () => {
    vi.useFakeTimers();
    const { tokensReq, cmp } = setup();
    tokensReq().flush({ count: 0, page: 1, pagesize: 15, tokens: [] });

    cmp['onSearch']('TO');
    cmp['onSearch']('TOTP00');
    vi.advanceTimersByTime(299);
    TestBed.inject(HttpTestingController).expectNone((r) => r.url === '/bff/privacyidea/tokens');
    vi.advanceTimersByTime(2);

    const req = tokensReq();
    expect(req.request.params.get('serial')).toBe('TOTP00');
    expect(req.request.params.get('page')).toBe('1');
    req.flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
  });

  it('filtre de statut : désactivés et non assignés', () => {
    const { tokensReq, cmp } = setup();
    tokensReq().flush({ count: 0, page: 1, pagesize: 15, tokens: [] });

    cmp['onStatus']({ target: { value: 'disabled' } } as unknown as Event);
    let req = tokensReq();
    expect(req.request.params.get('active')).toBe('false');
    expect(req.request.params.has('assigned')).toBe(false);
    req.flush({ count: 0, page: 1, pagesize: 15, tokens: [] });

    cmp['onStatus']({ target: { value: 'unassigned' } } as unknown as Event);
    req = tokensReq();
    expect(req.request.params.get('assigned')).toBe('false');
    expect(req.request.params.has('active')).toBe(false);
    req.flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
  });

  it('pagination : la page et la taille demandées sont transmises', () => {
    const { tokensReq, cmp } = setup();
    tokensReq().flush({ count: 100, page: 1, pagesize: 15, tokens: [] });

    cmp['onPage']({ pageIndex: 3, pageSize: 25, length: 100 });
    const req = tokensReq();
    expect(req.request.params.get('page')).toBe('4');
    expect(req.request.params.get('pagesize')).toBe('25');
    req.flush({ count: 100, page: 4, pagesize: 25, tokens: [] });
  });

  it('interface : un clic sur chaque en-tête triable, le filtre, la saisie et la pagination déclenchent une lecture', () => {
    vi.useFakeTimers();
    const { fixture, tokensReq, el } = setup();
    tokensReq().flush({ count: 100, page: 1, pagesize: 15, tokens: [JETON] });
    fixture.detectChanges();

    const entetes = el.querySelectorAll<HTMLElement>('th.sortable');
    expect(entetes.length).toBe(6);
    const colonnes: string[] = [];
    for (const entete of Array.from(entetes)) {
      entete.click();
      const req = tokensReq();
      colonnes.push(req.request.params.get('sortby') ?? '');
      req.flush({ count: 100, page: 1, pagesize: 15, tokens: [JETON] });
      fixture.detectChanges();
    }
    expect(colonnes).toEqual(['serial', 'tokentype', 'username', 'description', 'active', 'failcount']);

    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = 'active';
    select.dispatchEvent(new Event('change'));
    let req = tokensReq();
    expect(req.request.params.get('active')).toBe('true');
    req.flush({ count: 100, page: 1, pagesize: 15, tokens: [JETON] });
    fixture.detectChanges();

    const champ = el.querySelector('input[type="search"]') as HTMLInputElement;
    champ.value = 'abc';
    champ.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(301);
    req = tokensReq();
    expect(req.request.params.get('serial')).toBe('abc');
    req.flush({ count: 100, page: 1, pagesize: 15, tokens: [JETON] });
    fixture.detectChanges();

    (el.querySelector('.mat-mdc-paginator-navigation-next') as HTMLElement).click();
    req = tokensReq();
    expect(req.request.params.get('page')).toBe('2');
    req.flush({ count: 100, page: 2, pagesize: 15, tokens: [JETON] });
  });

  it('un jeton révoqué ou verrouillé est signalé en texte', () => {
    const { fixture, tokensReq, el } = setup();
    tokensReq().flush({ count: 2, page: 1, pagesize: 15, tokens: [{ ...JETON, revoked: true }, { ...JETON, serial: 'TOTP0002', locked: true }] });
    fixture.detectChanges();

    const lignes = el.querySelectorAll('tr[mat-row]');
    expect(lignes[0].textContent).toContain('Révoqué');
    expect(lignes[1].textContent).toContain('Verrouillé');
  });
});

describe('PiTokens : actions d\'écriture', () => {
  let ask: ReturnType<typeof vi.spyOn>;
  let notify: ReturnType<typeof vi.spyOn>;

  /** Ouvre la page avec le profil demandé ; la liste contient un jeton actif assigné avec un échec. */
  function setupAs(role: 'admin' | 'consultation', jeton = JETON) {
    sessionStorage.setItem('totp-admin-cas-session', JSON.stringify({ username: 'utilisateur.test', role }));
    const ctx = setup();
    ctx.tokensReq().flush({ count: 1, page: 1, pagesize: 15, tokens: [jeton] });
    ctx.fixture.detectChanges();
    return ctx;
  }

  beforeEach(() => {
    sessionStorage.clear();
    ask = vi.spyOn(ConfirmService.prototype, 'ask').mockReturnValue(of(true));
    notify = vi.spyOn(NotificationService.prototype, 'show').mockReturnValue(undefined);
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  /** Après une écriture réussie, la liste et les compteurs sont relus. */
  function flushReload(http: HttpTestingController, tokensReq: () => TestRequest) {
    tokensReq().flush({ count: 0, page: 1, pagesize: 15, tokens: [] });
    http.expectOne('/bff/privacyidea/summary').flush({ tokens: 0, disabled: 0, unassigned: 0, challenges: 0 });
  }

  const boutons = (el: HTMLElement) => Array.from(el.querySelectorAll('td.actions-cell button')).map((b) => b.getAttribute('aria-label'));

  it('profil consultation : aucune colonne ni bouton d\'action', () => {
    const { el } = setupAs('consultation');
    expect(el.querySelector('td.actions-cell')).toBeNull();
    expect(el.textContent).not.toContain('Actions');
  });

  it('profil administrateur : désactiver, remettre à zéro, retirer l\'assignation et supprimer', () => {
    const { el } = setupAs('admin');
    expect(boutons(el)).toEqual([
      'Désactiver le jeton TOTP0001',
      'Remettre à zéro le compteur d\'échecs du jeton TOTP0001',
      'Retirer l\'assignation du jeton TOTP0001',
      'Supprimer le jeton TOTP0001',
    ]);
  });

  it('jeton sans échec ni utilisateur : seuls activer/désactiver et supprimer restent proposés', () => {
    const { el } = setupAs('admin', { ...JETON, failCount: 0, username: '', active: false });
    expect(boutons(el)).toEqual(['Activer le jeton TOTP0001', 'Supprimer le jeton TOTP0001']);
  });

  const CAS = [
    { nom: 'désactivation', index: 0, methode: 'POST', url: '/bff/privacyidea/tokens/TOTP0001/disable', texte: 'Jeton TOTP0001 désactivé.' },
    { nom: 'remise à zéro', index: 1, methode: 'POST', url: '/bff/privacyidea/tokens/TOTP0001/reset', texte: 'Compteur d\'échecs du jeton TOTP0001 remis à zéro.' },
    { nom: 'retrait d\'assignation', index: 2, methode: 'POST', url: '/bff/privacyidea/tokens/TOTP0001/unassign', texte: 'Assignation du jeton TOTP0001 retirée.' },
    { nom: 'suppression', index: 3, methode: 'DELETE', url: '/bff/privacyidea/tokens/TOTP0001', texte: 'Jeton TOTP0001 supprimé.' },
  ];

  for (const cas of CAS) {
    it(`${cas.nom} : confirmation, appel du BFF, notification, puis liste et compteurs relus`, () => {
      const { http, tokensReq, el } = setupAs('admin');
      (el.querySelectorAll('td.actions-cell button')[cas.index] as HTMLElement).click();

      expect(ask).toHaveBeenCalledTimes(1);
      const req = http.expectOne(cas.url);
      expect(req.request.method).toBe(cas.methode);
      req.flush({ ok: true, serial: 'TOTP0001', action: 'x' });
      expect(notify).toHaveBeenCalledWith(cas.texte);
      flushReload(http, tokensReq);
    });
  }

  it('activation d\'un jeton désactivé', () => {
    const { http, tokensReq, el } = setupAs('admin', { ...JETON, active: false });
    (el.querySelectorAll('td.actions-cell button')[0] as HTMLElement).click();
    http.expectOne('/bff/privacyidea/tokens/TOTP0001/enable').flush({ ok: true, serial: 'TOTP0001', action: 'x' });
    expect(notify).toHaveBeenCalledWith('Jeton TOTP0001 activé.');
    flushReload(http, tokensReq);
  });

  it('confirmation refusée : aucun appel, aucune notification', () => {
    ask.mockReturnValue(of(false));
    const { http, el } = setupAs('admin');
    (el.querySelectorAll('td.actions-cell button')[3] as HTMLElement).click();
    http.expectNone('/bff/privacyidea/tokens/TOTP0001');
    expect(notify).not.toHaveBeenCalled();
  });

  it('erreurs : 403, 404 et panne annoncées par un message distinct', () => {
    const { http, el } = setupAs('admin');
    const cliquer = () => (el.querySelectorAll('td.actions-cell button')[3] as HTMLElement).click();

    cliquer();
    http.expectOne('/bff/privacyidea/tokens/TOTP0001').flush({}, { status: 403, statusText: 'Forbidden' });
    expect(notify).toHaveBeenLastCalledWith('Action refusée : le profil administrateur est requis.');

    cliquer();
    http.expectOne('/bff/privacyidea/tokens/TOTP0001').flush({}, { status: 404, statusText: 'Not Found' });
    expect(notify).toHaveBeenLastCalledWith('Jeton introuvable : il a peut-être déjà été supprimé.');

    cliquer();
    http.expectOne('/bff/privacyidea/tokens/TOTP0001').flush({}, { status: 502, statusText: 'Bad Gateway' });
    expect(notify).toHaveBeenLastCalledWith("Échec de l'action : privacyIDEA est indisponible ou a refusé la demande.");
  });
});
