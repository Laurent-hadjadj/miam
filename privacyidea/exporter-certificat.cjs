#!/usr/bin/env node
'use strict';

/**
 * Enregistre le certificat présenté par un serveur privacyIDEA au format PEM, pour que le BFF l'accepte
 * (variable NODE_EXTRA_CA_CERTS). Utile quand le serveur a un certificat auto-signé.
 *
 * Usage : node privacyidea/exporter-certificat.cjs [fichier-env] [fichier-sortie.pem]
 *   fichier-env     défaut : privacyidea/autre.env (variable PI_BASE_URL)
 *   fichier-sortie  défaut : privacyidea/poc.pem (ignoré par git, comme tout *.pem)
 *
 * Attention : il n'y a aucune vérification ici (le certificat est justement inconnu). Contrôlez l'empreinte
 * affichée avec celle du serveur avant de lui faire confiance. Aucune donnée secrète n'est lue ni envoyée.
 */
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');

const fichierEnv = path.resolve(process.argv[2] ?? path.join(__dirname, 'autre.env'));
const sortie = path.resolve(process.argv[3] ?? path.join(__dirname, 'poc.pem'));
const ligne = fs.readFileSync(fichierEnv, 'utf8').split(/\r?\n/).find((l) => l.startsWith('PI_BASE_URL='));
if (!ligne) { console.error(`PI_BASE_URL absent de ${fichierEnv}`); process.exit(1); }
const url = new URL(ligne.slice('PI_BASE_URL='.length).trim());
const port = Number(url.port || 443);
const estIp = require('node:net').isIP(url.hostname) !== 0;

const socket = tls.connect({ host: url.hostname, port, servername: estIp ? undefined : url.hostname, rejectUnauthorized: false, timeout: 8000 }, () => {
  const cert = socket.getPeerCertificate(true);
  const pem = `-----BEGIN CERTIFICATE-----\n${cert.raw.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  fs.writeFileSync(sortie, pem);
  const alt = cert.subjectaltname ?? '(aucun)';
  console.log(`Certificat enregistré : ${sortie}`);
  console.log(`Empreinte SHA-256     : ${cert.fingerprint256}`);
  console.log(`Valide jusqu'au       : ${cert.valid_to}`);
  const cn = cert.subject?.CN ?? '(aucun)';
  console.log(`Sujet (CN)            : ${cn}`);
  console.log(`Émetteur (CN)         : ${cert.issuer?.CN ?? '(aucun)'}`);
  console.log(`Noms alternatifs      : ${alt}`);
  const hote = url.hostname;
  // Node n'utilise le CN qu'en l'absence de noms alternatifs, et seulement pour un nom DNS (jamais une IP).
  const noms = alt === '(aucun)' ? (estIp ? [] : [cn]) : alt.split(/,\s*/).map((a) => a.replace(/^(DNS|IP Address):/, ''));
  const couvre = noms.includes(hote);
  console.log(couvre
    ? `L'hôte ${hote} figure dans le certificat : la vérification de Node passera.`
    : `ATTENTION : ${hote} ne figure pas dans les noms alternatifs. Node refusera (ERR_TLS_CERT_ALTNAME_INVALID) même avec ce fichier : mettez dans PRIVACYIDEA_BASE_URL un nom DNS qui correspond au certificat (CN ci-dessus, ou ses noms alternatifs).`);
  socket.end();
});
socket.on('timeout', () => { console.error('Délai dépassé : serveur injoignable (VPN ?).'); socket.destroy(); process.exit(1); });
socket.on('error', (e) => { console.error(`Échec : ${e.code ?? e.message}`); process.exit(1); });
