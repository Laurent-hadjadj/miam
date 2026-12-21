#!/usr/bin/env node
'use strict';

/**
 * Vérifie, contre une instance privacyIDEA réelle, ce dont le module MIAM dépend : filtres, tri, pagination,
 * dates et droits. Il réutilise le CLIENT et les NORMALISATIONS du BFF (server/modules/privacyidea.js),
 * donc ce qui passe ici passera dans MIAM. Lecture seule : uniquement des GET.
 *
 * Usage (depuis la racine du projet) :  node privacyidea/verifier-autre.cjs [fichier-env]   (défaut : privacyidea/autre.env)
 * Variables lues : PI_BASE_URL, PI_REALM, PI_ADMIN, PI_ADMIN_PASS, PI_INSECURE (voir autre.env.example).
 *
 * La sortie ne contient que des compteurs, des types et des booleens : aucun nom d'utilisateur, aucune série,
 * aucun mot de passe. Elle peut être collée dans une conversation.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createPrivacyideaClient, normalizeToken, normalizeAuditEntry } = require('../server/modules/privacyidea');

const fichier = path.resolve(process.argv[2] ?? path.join(__dirname, 'autre.env'));
const env = Object.fromEntries(
  fs.readFileSync(fichier, 'utf8').split(/\r?\n/)
    .filter((ligne) => /^PI_[A-Z_]+=/.test(ligne))
    .map((ligne) => [
      ligne.slice(0, ligne.indexOf('=')),
      ligne.slice(ligne.indexOf('=') + 1).trim().replace(/^"([^"]*)"|'([^']*)'$/, (_, doubleQuote, singleQuote) => doubleQuote ?? singleQuote),
    ]),
);
for (const cle of ['PI_BASE_URL', 'PI_ADMIN', 'PI_ADMIN_PASS']) {
  if (!env[cle]) { console.error(`${cle} absent de ${fichier}`); process.exit(1); }
}

// Certificat auto-signé : accepté pour CE script seulement (le BFF, lui, exige NODE_EXTRA_CA_CERTS).
if (env.PI_INSECURE === 'true') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const client = createPrivacyideaClient({
  baseUrl: env.PI_BASE_URL.replace(/\/$/, ''), username: env.PI_ADMIN, password: env.PI_ADMIN_PASS, realm: env.PI_REALM ?? '',
});

const erreur = (e) => `ERREUR(code ${e.code ?? '-'}, http ${e.status ?? '-'}, ${e.message})`;
const essai = async (nom, fn) => { try { console.log(`${nom} : ${await fn()}`); } catch (e) { console.log(`${nom} : ${erreur(e)}`); } };
const total = async (chemin, params = {}) => Number((await client.get(chemin, { pagesize: 1, page_size: 1, ...params })).count);
const compte = (liste, f) => JSON.stringify(liste.reduce((a, x) => { const k = f(x) || '(vide)'; a[k] = (a[k] ?? 0) + 1; return a; }, {}));

(async () => {
  console.log(`Instance : ${new URL(env.PI_BASE_URL).protocol}//<hôte masqué>  |  realm : ${env.PI_REALM ? 'renseigné' : 'absent'}`);

  await essai('Authentification du compte (POST /auth)', async () => { await client.get('/token/', { pagesize: 1 }); return 'OK (JWT obtenu, en-tête Authorization accepté)'; });

  console.log('\n-- Jetons');
  await essai('total / actifs / désactivés', async () => `${await total('/token/')} / ${await total('/token/', { active: 'true' })} / ${await total('/token/', { active: 'false' })}`);
  await essai('assignés / non assignés', async () => `${await total('/token/', { assigned: 'true' })} / ${await total('/token/', { assigned: 'false' })}`);
  await essai('par type (totp, email, hotp, push, webauthn…)', async () => {
    const tous = (await client.get('/token/', { pagesize: 1000 })).tokens.map(normalizeToken);
    return compte(tous, (t) => t.type);
  });
  await essai('recherche série « *TOTP* » / « *zzzz* »', async () => `${await total('/token/', { serial: '*TOTP*' })} / ${await total('/token/', { serial: '*zzzz*' })}`);
  await Promise.all(['serial', 'tokentype', 'username', 'active', 'failcount', 'description'].map((colonne) =>
    essai(`tri par ${colonne}`, async () => `OK (${(await client.get('/token/', { pagesize: 2, sortby: colonne, sortdir: 'desc' })).tokens.length} lignes)`),
  ));
  await essai('pagination (page 1 puis page 2, 3 par page)', async () => {
    const a = (await client.get('/token/', { pagesize: 3, page: 1, sortby: 'serial' })).tokens.map((t) => t.serial);
    const b = (await client.get('/token/', { pagesize: 3, page: 2, sortby: 'serial' })).tokens.map((t) => t.serial);
    return `${a.length} + ${b.length} lignes, pages disjointes : ${a.every((s) => !b.includes(s))}`;
  });
  await essai('dates normalisées (jetons)', async () => {
    const tous = (await client.get('/token/', { pagesize: 1000 })).tokens.map(normalizeToken);
    return `création absente : ${tous.filter((t) => !t.createdAt).length}, assignation absente : ${tous.filter((t) => !t.assignedAt).length}, dernière auth. présente : ${tous.filter((t) => t.lastAuthAt).length} / ${tous.length}`;
  });
  await essai('jetons par realm utilisateur (realm configuré / autres)', async () => {
    const tous = (await client.get('/token/', { pagesize: 1000 })).tokens.map(normalizeToken);
    const dansRealm = tous.filter((t) => t.userRealm === env.PI_REALM).length;
    const autres = tous.filter((t) => t.username && t.userRealm !== env.PI_REALM).length;
    return `${dansRealm} dans le realm configuré, ${autres} assigné(s) à un autre realm, ${tous.filter((t) => !t.username).length} non assigné(s)`;
  });
  await essai('utilisateur du realm configuré (user + realm) / utilisateur inconnu', async () => {
    const tous = (await client.get('/token/', { pagesize: 1000 })).tokens.map(normalizeToken);
    const connu = tous.find((t) => t.username && t.userRealm === env.PI_REALM);
    if (!connu) return 'aucun jeton assigné dans le realm configuré : vérifier PI_REALM';
    const ok = await total('/token/', { user: connu.username, realm: env.PI_REALM });
    let inconnu;
    try { inconnu = await total('/token/', { user: 'zz_inconnu_zz', realm: env.PI_REALM }); } catch (e) { inconnu = `code ${e.code ?? '-'} (le BFF le traduit en liste vide si 904)`; }
    return `${ok} jeton(s) / ${inconnu}`;
  });
  await essai('même utilisateur sans realm (realm par défaut du serveur)', async () => {
    const connu = (await client.get('/token/', { pagesize: 1000 })).tokens.map(normalizeToken).find((t) => t.username && t.userRealm === env.PI_REALM);
    if (!connu) return 'sans objet';
    try { return `${await total('/token/', { user: connu.username })} jeton(s)`; } catch (e) { return `ERREUR(code ${e.code ?? '-'})`; }
  });

  console.log('\n-- Défis en cours');
  await essai('nombre de défis', async () => total('/token/challenges/'));

  console.log('\n-- Journal d\'audit');
  await essai('total / réussis / échecs', async () => `${await total('/audit/')} / ${await total('/audit/', { success: '1' })} / ${await total('/audit/', { success: '0' })}`);
  await essai('filtre action « *token* »', async () => total('/audit/', { action: '*token*' }));
  await essai('format des dates / ordre décroissant', async () => {
    const lignes = (await client.get('/audit/', { page_size: 20, sortorder: 'desc' })).auditdata;
    const normalisees = lignes.map(normalizeAuditEntry);
    const formats = compte(lignes, (l) => String(l.date).replace(/\d/g, '9'));
    return `${formats} ; date illisible : ${normalisees.filter((e) => !e.date).length} ; décroissant : ${normalisees.every((e, i) => i === 0 || e.date <= normalisees[i - 1].date)}`;
  });
  await essai('temps de lecture de 100 entrées', async () => { const t0 = Date.now(); await client.get('/audit/', { page_size: 100, sortorder: 'desc' }); return `${Date.now() - t0} ms`; });

  console.log('\nTerminé (lecture seule : aucun GET modifiant, aucune écriture).');
})().catch((e) => { console.error('Arrêt :', erreur(e)); process.exit(1); });
