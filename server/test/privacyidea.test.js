'use strict';

/**
 * Tests du module privacyIDEA du BFF (lecture seule) contre un serveur privacyIDEA factice
 * (`fake-privacyidea.js`, contrat relevé sur la 3.13.3).
 *
 * Ce que le fichier vérifie : module absent quand il n'est pas déployé, session obligatoire,
 * lecture seule (405), liste blanche des champs (aucune graine, aucune adresse IP), normalisation des dates
 * en UTC, filtres et tri transmis, validation des paramètres (400), utilisateur inconnu = liste vide,
 * JWT du compte de service réutilisé puis renouvelé après un 401, pannes amont = 502 générique, résumé de la synthèse.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../app');
const { normalizeToken, normalizeAuditEntry, normalizeChallenge, toIsoUtc } = require('../modules/privacyidea');
const { startFakePrivacyidea, SERVICE } = require('./fake-privacyidea');

/** CAS minimal : tout ticket `ST-admin` / `ST-lecture` ouvre une session aux groupes correspondants. */
function startFakeCas() {
  const groupes = { 'ST-admin': 'GRP_MIAM_ADMIN', 'ST-lecture': 'GRP_MIAM_CONSULT' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://fake');
    const groupe = groupes[url.searchParams.get('ticket')];
    res.setHeader('Content-Type', 'text/xml');
    res.end(groupe
      ? `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationSuccess><cas:user>alice</cas:user><cas:attributes><cas:memberOf>CN=${groupe},OU=G,DC=exemple,DC=fr</cas:memberOf></cas:attributes></cas:authenticationSuccess></cas:serviceResponse>`
      : '<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationFailure code="INVALID_TICKET"/></cas:serviceResponse>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function startBff({ modules = ['cas', 'privacyidea'], piOptions, password = SERVICE.password } = {}) {
  const pi = await startFakePrivacyidea(piOptions);
  const cas = await startFakeCas();
  const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miam-pi-'));
  fs.writeFileSync(path.join(staticDir, 'index.html'), '<html>SPA</html>');
  const casUrl = `http://127.0.0.1:${cas.address().port}`;
  const { app, audit } = createApp({
    prefixUrl: '',
    modules,
    privacyidea: { baseUrl: pi.url, username: SERVICE.username, password, realm: 'utilisateurs' },
    casBaseUrl: casUrl,
    casActuatorBaseUrl: `${casUrl}/actuator`,
    casBaseUrlPublic: '',
    actuatorUsername: 'a',
    actuatorPassword: 'b',
    sessionSecret: 'secret',
    cookieSecure: false,
    appVersion: '9.9.9',
    adminGroups: ['grp_miam_admin'],
    consultationGroups: ['grp_miam_consult'],
    staticDir,
    auditDbPath: ':memory:',
  });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const request = async (method, url, body) => {
    const response = await fetch(base + url, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    const setCookie = response.headers.getSetCookie();
    if (setCookie.length > 0) cookie = setCookie[0].split(';')[0];
    return response;
  };
  return {
    pi,
    audit,
    request,
    login: async (ticket = 'ST-admin') => { const r = await request('POST', '/bff/session', { ticket, service: 'http://app/' }); if (r.status !== 200) throw new Error('login ' + r.status + ' ' + await r.text()); return r; },
    json: async (url) => (await request('GET', url)).json(),
    stop: async () => {
      await new Promise((resolve) => server.close(resolve));
      await new Promise((resolve) => cas.close(resolve));
      await pi.close();
      audit.close();
      fs.rmSync(staticDir, { recursive: true, force: true });
    },
  };
}

test('module non déployé : aucune route privacyIDEA, rien n\'est appelé', async () => {
  const bff = await startBff({ modules: ['cas'] });
  try {
    await bff.login();
    const response = await bff.request('GET', '/bff/privacyidea/tokens');
    assert.equal(response.headers.get('content-type')?.includes('json'), false, 'repli SPA, pas une API');
    assert.equal(bff.pi.received.logins, 0);
  } finally {
    await bff.stop();
  }
});

test('sans session : 401 sur toutes les routes, privacyIDEA n\'est pas appelé', async () => {
  const bff = await startBff();
  try {
    for (const route of ['tokens', 'challenges', 'audit', 'summary', 'audit-summary']) {
      assert.equal((await bff.request('GET', `/bff/privacyidea/${route}`)).status, 401, route);
    }
    assert.equal(bff.pi.received.logins, 0);
    assert.equal(bff.pi.received.requests.length, 0);
  } finally {
    await bff.stop();
  }
});

test('verbes : seuls GET, POST /tokens/:serial/<action> et DELETE /tokens/:serial passent, le reste est refusé (405) sans appel amont', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    const refuses = [
      ['PUT', '/tokens/TOTP0001'], ['PATCH', '/tokens/TOTP0001'], ['POST', '/tokens/TOTP0001'],
      ['POST', '/tokens/TOTP0001/delete'], ['POST', '/tokens/TOTP0001/revoke'], ['DELETE', '/tokens/TOTP0001/disable'],
      ['POST', '/summary'], ['DELETE', '/audit'], ['POST', '/tokens'], ['PUT', '/tokens/TOTP0001/disable'],
    ];
    for (const [method, route] of refuses) {
      const response = await bff.request(method, `/bff/privacyidea${route}`);
      assert.equal(response.status, 405, `${method} ${route}`);
      assert.equal(response.headers.get('allow'), 'GET');
    }
    assert.equal(bff.pi.received.requests.length, 0);
  } finally {
    await bff.stop();
  }
});

const ACTIONS = [
  { name: 'disable', method: 'POST', route: 'disable', audit: 'PI_DISABLE_TOKEN', serial: 'TOTP0002', check: (t) => t.active === false },
  { name: 'enable', method: 'POST', route: 'enable', audit: 'PI_ENABLE_TOKEN', serial: 'TOTP0003', check: (t) => t.active === true },
  { name: 'reset', method: 'POST', route: 'reset', audit: 'PI_RESET_FAILCOUNT', serial: 'TOTP0001', check: (t) => t.failcount === 0 },
  { name: 'unassign', method: 'POST', route: 'unassign', audit: 'PI_UNASSIGN_TOKEN', serial: 'TOTP0002', check: (t) => t.username === '' },
  { name: 'delete', method: 'DELETE', route: '', audit: 'PI_DELETE_TOKEN', serial: 'TOTP0003', check: (t) => t === undefined },
];

for (const action of ACTIONS) {
  test(`écriture « ${action.name} » : administrateur, jeton modifié, entrée du journal MIAM (source privacyidea)`, async () => {
    const bff = await startBff();
    try {
      await bff.login();
      const path = `/bff/privacyidea/tokens/${action.serial}${action.route ? `/${action.route}` : ''}`;
      const response = await bff.request(action.method, path);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ok: true, serial: action.serial, action: action.audit });
      assert.equal(action.check(bff.pi.tokens.find((t) => t.serial === action.serial)), true);

      const [entry, ...others] = bff.audit.entries();
      assert.equal(others.length, 0);
      assert.equal(entry.action, action.audit);
      assert.equal(entry.target, action.serial);
      assert.equal(entry.source, 'privacyidea');
      assert.equal(entry.actor, 'alice', 'l\'acteur est l\'utilisateur de la session, jamais une valeur du client');
    } finally {
      await bff.stop();
    }
  });
}

test('écritures : le profil consultation reçoit 403, rien n\'est appelé ni journalisé', async () => {
  const bff = await startBff();
  try {
    await bff.login('ST-lecture');
    for (const [method, route] of [['POST', 'disable'], ['POST', 'enable'], ['POST', 'reset'], ['POST', 'unassign'], ['DELETE', '']]) {
      const response = await bff.request(method, `/bff/privacyidea/tokens/TOTP0001${route ? `/${route}` : ''}`);
      assert.equal(response.status, 403, `${method} ${route}`);
    }
    assert.equal(bff.pi.received.requests.length, 0);
    assert.equal(bff.audit.entries().length, 0);
  } finally {
    await bff.stop();
  }
});

test('écritures : sans session 401 ; série inconnue 404 ; série invalide 400 ; rien n\'est journalisé', async () => {
  const bff = await startBff();
  try {
    assert.equal((await bff.request('DELETE', '/bff/privacyidea/tokens/TOTP0001')).status, 401);
    await bff.login();
    assert.equal((await bff.request('DELETE', '/bff/privacyidea/tokens/INCONNU')).status, 404);
    const appels = bff.pi.received.requests.length;
    for (const serial of ['TOTP*', 'a%20b', 'x'.repeat(65), '%2A']) {
      assert.equal((await bff.request('POST', `/bff/privacyidea/tokens/${serial}/disable`)).status, 400, serial);
    }
    assert.equal(bff.pi.received.requests.length, appels, 'une série invalide n\'atteint jamais privacyIDEA');
    assert.equal(bff.audit.entries().length, 0);
    assert.equal(bff.pi.tokens.length, 5);
  } finally {
    await bff.stop();
  }
});

test('écritures : privacyIDEA en panne = 502 générique, rien de journalisé, jeton intact', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    bff.pi.failNext(1);
    const response = await bff.request('DELETE', '/bff/privacyidea/tokens/TOTP0001');
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: 'privacyIDEA indisponible' });
    assert.equal(bff.audit.entries().length, 0);
    assert.equal(bff.pi.tokens.length, 5);
  } finally {
    await bff.stop();
  }
});

test('écritures : série envoyée dans le corps (POST) ou le chemin (DELETE), compteurs de synthèse invalidés', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    assert.equal((await bff.json('/bff/privacyidea/summary')).tokens, 5);
    assert.equal((await bff.request('DELETE', '/bff/privacyidea/tokens/TOTP0004')).status, 200);
    assert.equal((await bff.json('/bff/privacyidea/summary')).tokens, 4, 'le cache est vidé par l\'écriture');
    await bff.request('POST', '/bff/privacyidea/tokens/TOTP0001/disable');
    assert.ok(bff.pi.received.bodies.includes('serial=TOTP0001'));
    assert.ok(bff.pi.received.requests.includes('DELETE /token/TOTP0004'));
  } finally {
    await bff.stop();
  }
});

test('jetons : liste blanche, dates ISO UTC, jamais la graine', async () => {
  const bff = await startBff();
  try {
    await bff.login('ST-lecture'); // le profil consultation peut lire
    const response = await bff.request('GET', '/bff/privacyidea/tokens');
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.doesNotMatch(text, /SECRET-OTP-KEY|otpkey/);
    const body = JSON.parse(text);
    assert.equal(body.count, 5);
    assert.deepEqual(Object.keys(body.tokens[0]).sort(), [
      'active', 'assignedAt', 'count', 'createdAt', 'description', 'failCount', 'lastAuthAt', 'locked',
      'maxFail', 'revoked', 'rolloutState', 'serial', 'type', 'userRealm', 'username',
    ]);
    assert.equal(body.tokens[0].serial, 'TOTP0001');
    assert.equal(body.tokens[0].createdAt, '2026-12-14T16:01:52.000Z');
    assert.equal(body.tokens[0].lastAuthAt, '2026-12-14T16:05:00.000Z');
    assert.equal(body.tokens[3].assignedAt, null);
  } finally {
    await bff.stop();
  }
});

test('jetons : pagination, tri, recherche par série, filtres actif / assigné / type', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    const page2 = await bff.json('/bff/privacyidea/tokens?page=2&pagesize=2');
    assert.equal(page2.count, 5);
    assert.deepEqual(page2.tokens.map((t) => t.serial), ['TOTP0003', 'TOTP0004']);

    const tri = await bff.json('/bff/privacyidea/tokens?sortby=serial&sortdir=desc&pagesize=2');
    assert.deepEqual(tri.tokens.map((t) => t.serial), ['TOTP0004', 'TOTP0003']);

    const recherche = await bff.json('/bff/privacyidea/tokens?serial=0002');
    assert.deepEqual(recherche.tokens.map((t) => t.serial), ['TOTP0002'], 'recherche « contient » sans joker saisi');

    assert.equal((await bff.json('/bff/privacyidea/tokens?active=false')).count, 1);
    assert.equal((await bff.json('/bff/privacyidea/tokens?assigned=false')).count, 2);
    assert.equal((await bff.json('/bff/privacyidea/tokens?type=hotp')).count, 1);
    assert.equal((await bff.json('/bff/privacyidea/tokens?user=bin')).count, 2);
  } finally {
    await bff.stop();
  }
});

test('jetons : un utilisateur inconnu du realm donne une liste vide, pas une erreur', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    const response = await bff.request('GET', '/bff/privacyidea/tokens?user=inconnu');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { count: 0, page: 1, pagesize: 15, tokens: [] });
  } finally {
    await bff.stop();
  }
});

test('paramètres invalides : 400 sans appel amont', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    const invalides = [
      'tokens?pagesize=0', 'tokens?pagesize=101', 'tokens?pagesize=abc', 'tokens?page=-1',
      'tokens?sortby=otpkey', 'tokens?sortdir=up', 'tokens?active=oui', 'tokens?serial=a%26b%3Dc',
      'tokens?user=x%0d%0ay', 'audit?success=2', 'audit?action=%3Cscript%3E', 'audit?pagesize=1000',
    ];
    for (const route of invalides) {
      assert.equal((await bff.request('GET', `/bff/privacyidea/${route}`)).status, 400, route);
    }
    assert.equal(bff.pi.received.requests.length, 0);
  } finally {
    await bff.stop();
  }
});

test('journal d\'audit : entrées normalisées, sans adresse IP ni agent HTTP, filtres transmis', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    const text = await (await bff.request('GET', '/bff/privacyidea/audit')).text();
    assert.doesNotMatch(text, /10\.0\.0|curl|user_agent|"client"/);
    const body = JSON.parse(text);
    assert.equal(body.count, 3);
    assert.deepEqual(body.entries[0], {
      id: 3, date: '2026-12-14T16:02:11.494Z', action: 'POST /validate/check', success: false,
      administrator: '', user: 'daemon', realm: 'utilisateurs', serial: 'TOTP0001', tokenType: 'totp', info: 'wrong otp value',
    });
    assert.equal(body.entries[1].success, true);

    assert.equal((await bff.json('/bff/privacyidea/audit?user=bin')).count, 1);
    assert.equal((await bff.json('/bff/privacyidea/audit?success=0')).count, 1);
    assert.equal((await bff.json('/bff/privacyidea/audit?action=validate')).count, 1, 'recherche « contient »');
  } finally {
    await bff.stop();
  }
});

test('défis en cours : liste blanche, sans les données du défi', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    const text = await (await bff.request('GET', '/bff/privacyidea/challenges')).text();
    assert.doesNotMatch(text, /prive/);
    assert.deepEqual(JSON.parse(text), {
      count: 1,
      challenges: [{
        serial: 'TOTP0001', transactionId: '0123456789', createdAt: '2026-12-14T16:10:00.000Z',
        expiresAt: '2026-12-14T16:12:00.000Z', receivedCount: 1, otpValid: false,
      }],
    });
  } finally {
    await bff.stop();
  }
});

test('synthèse : quatre compteurs, gardés en cache quelques secondes', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    assert.deepEqual(await bff.json('/bff/privacyidea/summary'), { tokens: 5, disabled: 1, unassigned: 2, challenges: 1 });
    const appels = bff.pi.received.requests.length;
    assert.equal(appels, 4);
    await bff.json('/bff/privacyidea/summary');
    assert.equal(bff.pi.received.requests.length, appels, 'deuxième lecture servie par le cache');
  } finally {
    await bff.stop();
  }
});

test('résumé du journal : total, succès et échecs, en cache quelques secondes ; session obligatoire', async () => {
  const bff = await startBff();
  try {
    assert.equal((await bff.request('GET', '/bff/privacyidea/audit-summary')).status, 401);
    await bff.login();
    assert.deepEqual(await bff.json('/bff/privacyidea/audit-summary'), { total: 3, success: 2, failure: 1 });
    const appels = bff.pi.received.requests.length;
    assert.equal(appels, 3);
    await bff.json('/bff/privacyidea/audit-summary');
    assert.equal(bff.pi.received.requests.length, appels, 'deuxième lecture servie par le cache');
  } finally {
    await bff.stop();
  }
});

test('JWT du compte de service : une seule authentification pour plusieurs requêtes, même simultanées', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    await Promise.all(['tokens', 'audit', 'challenges'].map((r) => bff.request('GET', `/bff/privacyidea/${r}`)));
    await bff.request('GET', '/bff/privacyidea/tokens');
    assert.equal(bff.pi.received.logins, 1);
    assert.equal(new Set(bff.pi.received.authorizations).size, 1, 'le même JWT est réutilisé');
  } finally {
    await bff.stop();
  }
});

test('JWT refusé (401) : une réauthentification, puis la requête aboutit', async () => {
  const bff = await startBff();
  try {
    await bff.login();
    assert.equal((await bff.request('GET', '/bff/privacyidea/tokens')).status, 200);
    bff.pi.invalidateTokens();
    assert.equal((await bff.request('GET', '/bff/privacyidea/tokens')).status, 200);
    assert.equal(bff.pi.received.logins, 2);
  } finally {
    await bff.stop();
  }
});

test('JWT proche de l\'expiration : renouvelé avant l\'appel', async () => {
  const bff = await startBff({ piOptions: { ttlSeconds: 30 } });
  try {
    await bff.login();
    await bff.request('GET', '/bff/privacyidea/tokens');
    await bff.request('GET', '/bff/privacyidea/tokens');
    assert.equal(bff.pi.received.logins, 2, 'durée de vie inférieure à la marge : chaque appel se réauthentifie');
  } finally {
    await bff.stop();
  }
});

test('compte de service refusé ou serveur en erreur : 502 générique, aucun détail ni mot de passe', async () => {
  const mauvais = await startBff({ password: 'mauvais-mot-de-passe' });
  try {
    await mauvais.login();
    const response = await mauvais.request('GET', '/bff/privacyidea/tokens');
    assert.equal(response.status, 502);
    const text = await response.text();
    assert.deepEqual(JSON.parse(text), { error: 'privacyIDEA indisponible' });
    assert.doesNotMatch(text, /mauvais-mot-de-passe|4031|Wrong credentials/);
  } finally {
    await mauvais.stop();
  }

  const panne = await startBff();
  try {
    await panne.login();
    panne.pi.failNext();
    assert.equal((await panne.request('GET', '/bff/privacyidea/audit')).status, 502);
    assert.equal((await panne.request('GET', '/bff/privacyidea/audit')).status, 200, 'la panne passée, le service reprend');
  } finally {
    await panne.stop();
  }
});

test('normalisations : champs absents ou inattendus, dates sans fuseau', () => {
  assert.equal(toIsoUtc('2026-12-14T16:02:11.494627'), '2026-12-14T16:02:11.494Z');
  assert.equal(toIsoUtc('2026-12-14T16:02:11+01:00'), '2026-12-14T15:02:11.000Z');
  assert.equal(toIsoUtc(''), null);
  assert.equal(toIsoUtc(42), null);
  assert.equal(toIsoUtc('pas une date'), null);

  const jeton = normalizeToken({ serial: 'X', info: null });
  assert.equal(jeton.serial, 'X');
  assert.equal(jeton.active, false);
  assert.equal(jeton.createdAt, null);
  assert.equal(normalizeAuditEntry({}).success, false);
  assert.equal(normalizeAuditEntry({ success: true }).success, true);
  assert.deepEqual(normalizeChallenge({}).transactionId, '');
});
