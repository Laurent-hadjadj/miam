'use strict';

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

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createTlsFetch } = require('../modules/pi-fetch');

function startEcho() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const status = req.url.startsWith('/refus') ? 401 : 200;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ method: req.method, url: req.url, auth: req.headers.authorization ?? null, body: Buffer.concat(chunks).toString() }));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

test('createTlsFetch : GET et POST (corps, en-têtes, statut, JSON)', async () => {
  const { server, base } = await startEcho();
  try {
    const doFetch = createTlsFetch();
    const get = await doFetch(`${base}/token/?a=1`, { headers: { Authorization: 'jwt-1' } });
    assert.equal(get.ok, true);
    assert.deepEqual(await get.json(), { method: 'GET', url: '/token/?a=1', auth: 'jwt-1', body: '' });

    const post = await doFetch(`${base}/auth`, { method: 'POST', body: new URLSearchParams({ username: 'u', password: 'é p' }) });
    assert.equal((await post.json()).body, 'username=u&password=%C3%A9+p');

    const refus = await doFetch(`${base}/refus`);
    assert.equal(refus.ok, false);
    assert.equal(refus.status, 401);
  } finally {
    server.close();
  }
});

test('createTlsFetch : en HTTPS, transmet l\'autorité (ca) et le nom de vérification (servername)', async () => {
  let recu;
  const fauxHttps = {
    request(url, options, callback) {
      recu = { url: String(url), options };
      const { EventEmitter } = require('node:events');
      const response = new EventEmitter();
      response.statusCode = 200;
      const request = new EventEmitter();
      request.write = () => {};
      request.end = () => {
        callback(response);
        response.emit('data', Buffer.from('{"ok":true}'));
        response.emit('end');
      };
      return request;
    },
  };
  const doFetch = createTlsFetch({ ca: 'PEM', servername: 'SRVTEST' }, { https: fauxHttps });
  const reponse = await doFetch('https://172.21.0.1/auth', { method: 'POST', body: 'x=1' });
  assert.deepEqual(await reponse.json(), { ok: true });
  assert.equal(recu.url, 'https://172.21.0.1/auth');
  assert.equal(recu.options.ca, 'PEM');
  assert.equal(recu.options.servername, 'SRVTEST');
  assert.equal(recu.options.headers['Content-Length'], 3);
  // La vérification n'est jamais désactivée.
  assert.equal('rejectUnauthorized' in recu.options, false);
});

test('createTlsFetch : une erreur réseau est propagée', async () => {
  const doFetch = createTlsFetch();
  await assert.rejects(() => doFetch('http://127.0.0.1:1/'), (e) => e.code === 'ECONNREFUSED');
});
