'use strict';

/**
 * Serveur privacyIDEA factice pour les tests du BFF. Il imite le contrat relevé sur privacyIDEA 3.13.3
 * (enveloppe `result`, JWT d'une heure dans le corps de `/auth`, en-tête `Authorization`, pagination
 * `count`/`tokens`/`auditdata`, filtres `serial`, `user`, `active`, `assigned`, `type`, tri) sans aucune
 * dépendance réseau externe.
 *
 * Il sert à vérifier le comportement du BFF (JWT réutilisé puis renouvelé, filtrage, normalisation, erreurs), pas
 * celui de privacyIDEA : les réponses réelles sont relevées par `privacyidea/releve-api.sh`.
 */
const http = require('node:http');

const SERVICE = { username: 'svc-miam', password: 'svc-pass' };

function makeToken(serial, overrides = {}) {
  return {
    active: true, container_serial: '', count: 0, count_window: 10, description: '', failcount: 0, id: 1,
    info: { creation_date: '2026-12-14T16:01:52+00:00', hashlib: 'sha1', timeStep: '30', tokenkind: 'software' },
    locked: false, maxfail: 10, otplen: 6, realms: [], resolver: '', revoked: false, rollout_state: '',
    serial, sync_window: 1000, tokengroup: [], tokentype: 'totp', user_id: '', user_realm: '', username: '',
    // Champs qui ne doivent jamais atteindre le navigateur.
    otpkey: 'SECRET-OTP-KEY',
    ...overrides,
  };
}

const TOKENS = [
  makeToken('TOTP0001', { username: 'daemon', user_realm: 'utilisateurs', failcount: 1, description: 'Poste daemon', info: { creation_date: '2026-12-14T16:01:52+00:00', assignment_date: '2026-12-14T16:01:53+00:00', last_auth: '2026-12-14T16:05:00+00:00' } }),
  makeToken('TOTP0002', { username: 'bin', user_realm: 'utilisateurs' }),
  makeToken('TOTP0003', { username: 'bin', user_realm: 'utilisateurs', active: false, description: 'A desactiver' }),
  makeToken('TOTP0004'),
  makeToken('HOTP0005', { tokentype: 'hotp' }),
];

const AUDIT = [
  { number: 3, action: 'POST /validate/check', success: 0, user: 'daemon', realm: 'utilisateurs', serial: 'TOTP0001', token_type: 'totp', administrator: '', info: 'wrong otp value', date: '2026-12-14T16:02:11.494627', client: '10.0.0.5', user_utilisateur: 'curl' },
  { number: 2, action: 'GET /token/', success: 1, user: '', realm: '', serial: '', token_type: '', administrator: 'svc-miam', info: '', date: '2026-12-14T16:02:09.000000', client: '10.0.0.6', user_utilisateur: 'node' },
  { number: 1, action: 'POST /token/init', success: 1, user: 'bin', realm: 'utilisateurs', serial: 'TOTP0002', token_type: 'totp', administrator: 'admin', info: '', date: '2026-12-14T16:01:00.000000', client: '10.0.0.7', user_utilisateur: 'curl' },
];

function wildcard(pattern, value) {
  const regex = new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
  return regex.test(value);
}

function envelope(value) {
  return { id: 1, jsonrpc: '2.0', result: { status: true, value }, signature: 'x', time: 0, version: 'privacyIDEA 3.13.3', versionnumber: '3.13.3' };
}

function failure(code, message) {
  return { id: 1, jsonrpc: '2.0', result: { status: false, error: { code, message } }, signature: 'x', time: 0 };
}

/** JWT factice : seul `exp` (secondes) est lu par le BFF. */
function fakeJwt(expSeconds) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part({ username: SERVICE.username, role: 'admin', exp: expSeconds })}.sig`;
}

/**
 * Démarre le serveur factice sur un port libre.
 *
 * @param {{ ttlSeconds?: number, port?: number }} [options] `ttlSeconds` : durée de vie du JWT émis (3600 par défaut) ; `port` : 0 = port libre (tests), sinon port fixe (essai manuel)
 * @returns {Promise<{ url: string, tokens: object[], received: { logins: number, requests: string[], authorizations: string[], bodies: string[] }, invalidateTokens: () => void, failNext: (n?: number) => void, close: () => Promise<void> }>}
 */
function startFakePrivacyidea({ ttlSeconds = 3600, port = 0 } = {}) {
  const received = { logins: 0, requests: [], authorizations: [], bodies: [] };
  // Copie par instance : les écritures d'un test ne doivent pas se voir dans les suivants.
  const tokens = structuredClone(TOKENS);
  let valid = new Set();
  let counter = 0;
  let failures = 0;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://fake');
    const send = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));

    if (req.method === 'POST' && url.pathname === '/auth') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        received.logins++;
        const form = new URLSearchParams(raw);
        if (form.get('username') !== SERVICE.username || form.get('password') !== SERVICE.password) {
          return send(401, failure(4031, 'Authentication failure. Wrong credentials'));
        }
        const token = fakeJwt(Math.floor(Date.now() / 1000) + ttlSeconds) + `.${++counter}`;
        valid.add(token);
        return send(200, envelope({ token, role: 'admin', username: SERVICE.username, rights: [] }));
      });
      return;
    }

    received.requests.push(`${req.method} ${req.url}`);
    received.authorizations.push(req.headers.authorization ?? '');
    if (!valid.has(req.headers.authorization)) {
      return send(401, failure(4033, 'Authentication failure. Missing or invalid token'));
    }
    if (failures > 0) {
      failures--;
      return send(500, failure(-500, 'Internal Server Error'));
    }

    const q = url.searchParams;

    // Écritures : désactiver, activer, remettre à zéro, désassigner (POST, série dans le corps) et supprimer (DELETE).
    if (req.method === 'POST' || req.method === 'DELETE') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        received.bodies.push(raw);
        const action = req.method === 'DELETE' ? 'delete' : url.pathname.replace('/token/', '');
        const serial = req.method === 'DELETE' ? decodeURIComponent(url.pathname.replace('/token/', '')) : new URLSearchParams(raw).get('serial');
        const token = tokens.find((t) => t.serial === serial);
        if (!['delete', 'disable', 'enable', 'reset', 'unassign'].includes(action)) return send(404, failure(404, 'not found'));
        if (!token) return send(200, envelope(0));
        if (action === 'delete') tokens.splice(tokens.indexOf(token), 1);
        if (action === 'disable') token.active = false;
        if (action === 'enable') token.active = true;
        if (action === 'reset') token.failcount = 0;
        if (action === 'unassign') { token.username = ''; token.user_id = ''; token.user_realm = ''; }
        return send(200, envelope(1));
      });
      return;
    }
    const page = Number(q.get('page') ?? 1);
    const size = Number(q.get('pagesize') ?? q.get('page_size') ?? 15);

    if (url.pathname === '/token/') {
      if (q.get('user') && q.get('realm') && !tokens.some((t) => t.username === q.get('user'))) {
        return send(200, failure(904, 'ERR904: The user can not be found in any resolver in this realm!'));
      }
      let list = tokens.filter((t) =>
        (!q.get('serial') || wildcard(q.get('serial'), t.serial)) &&
        (!q.get('user') || t.username === q.get('user')) &&
        (!q.get('type') || t.tokentype === q.get('type')) &&
        (q.get('active') === null || String(t.active) === q.get('active')) &&
        (q.get('assigned') === null || String(t.username !== '') === q.get('assigned')));
      if (q.get('sortby')) {
        const key = q.get('sortby');
        const dir = q.get('sortdir') === 'desc' ? -1 : 1;
        list = [...list].sort((a, b) => (a[key] > b[key] ? dir : a[key] < b[key] ? -dir : 0));
      }
      return send(200, envelope({ count: list.length, next: null, prev: null, tokens: list.slice((page - 1) * size, page * size) }));
    }
    if (url.pathname === '/token/challenges/') {
      const challenges = [{ serial: 'TOTP0001', transaction_id: '0123456789', timestamp: '2026-12-14T16:10:00.000000', expiration: '2026-12-14T16:12:00.000000', received_count: 1, otp_valid: false, data: 'prive', session: '' }];
      return send(200, envelope({ challenges: challenges.slice(0, size), count: challenges.length, current: 1, next: null, prev: null }));
    }
    if (url.pathname === '/audit/') {
      let list = AUDIT.filter((a) =>
        (!q.get('user') || a.user === q.get('user')) &&
        (!q.get('serial') || wildcard(q.get('serial'), a.serial)) &&
        (!q.get('action') || wildcard(q.get('action'), a.action)) &&
        (q.get('success') === null || String(a.success) === q.get('success')));
      return send(200, envelope({ auditcolumns: [], auditdata: list.slice((page - 1) * size, page * size), count: list.length, current: page, next: null, prev: null }));
    }
    return send(404, failure(404, 'not found'));
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      received,
      tokens,
      invalidateTokens: () => { valid = new Set(); },
      failNext: (n = 1) => { failures = n; },
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

module.exports = { startFakePrivacyidea, SERVICE };
