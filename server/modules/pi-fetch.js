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

/**
 * `fetch` minimal pour un serveur privacyIDEA au certificat privé : il permet de
 *  - faire confiance à une autorité précise (`ca`, contenu PEM) sans variable NODE_EXTRA_CA_CERTS ;
 *  - vérifier le certificat sous un autre nom que celui de l'adresse (`servername`), par exemple quand le serveur
 *    est joint par son adresse IP alors que son certificat porte un nom de machine (CN) et aucun nom alternatif.
 * La vérification du certificat reste ENTIÈRE : on choisit seulement l'autorité et le nom attendus, on ne
 * la désactive jamais.
 *
 * Seule la partie de l'interface `fetch` utilisée par le client est fournie : `ok`, `status` et `json()`.
 */
const http = require('node:http');
const https = require('node:https');

/**
 * @param {{ ca?: string, servername?: string }} options
 * @param {{ http?: typeof http, https?: typeof https }} [transports] injections pour les tests
 * @returns {(url: string, init?: { method?: string, headers?: Record<string, string>, body?: URLSearchParams | string, signal?: AbortSignal }) => Promise<{ ok: boolean, status: number, json: () => Promise<unknown> }>}
 */
function createTlsFetch({ ca, servername } = {}, transports = {}) {
  const transport = { http: transports.http ?? http, https: transports.https ?? https };
  return function tlsFetch(url, init = {}) {
    return new Promise((resolve, reject) => {
      const target = new URL(url);
      const secure = target.protocol === 'https:';
      const body = init.body === undefined ? undefined : String(init.body);
      const headers = { ...init.headers };
      if (body !== undefined) headers['Content-Length'] = Buffer.byteLength(body);
      const options = {
        method: init.method ?? 'GET',
        headers,
        signal: init.signal,
        ...(secure && ca ? { ca } : {}),
        ...(secure && servername ? { servername } : {}),
      };
      const request = transport[secure ? 'https' : 'http'].request(target, options, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const status = response.statusCode ?? 0;
          resolve({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(text) });
        });
      });
      request.on('error', reject);
      if (body !== undefined) request.write(body);
      request.end();
    });
  };
}

module.exports = { createTlsFetch };
