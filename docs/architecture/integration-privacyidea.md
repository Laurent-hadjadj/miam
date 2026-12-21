# 🔌 Intégration privacyIDEA

Cette page décrit ce que MIAM peut faire avec **privacyIDEA CE** et ce que le serveur privacyIDEA doit fournir. Elle accompagne le module privacyIDEA de la version 2.0.0 ([Architecture 2.0.0](architecture-2.0.0.md)).

> [!IMPORTANT]
> Cette page repose sur la **documentation officielle** de privacyIDEA, complétée par les **réponses réelles** relevées sur une instance de test en version **3.13.3** ([Instance de test](../developpement/privacyidea-local.md)) et sur une instance en version **3.14**. Les points marqués **à confirmer** restent à vérifier.

## 1️⃣ Prérequis

- **MIAM reste adossé au CAS** : la connexion des utilisateurs passe toujours par le serveur CAS (CAS + TOTP). privacyIDEA n'est qu'une source de données supplémentaire, activée au déploiement. Un déploiement « privacyIDEA seul » n'existe pas.
- Un serveur privacyIDEA joignable par le BFF (jamais par le navigateur).
- Un **compte de service** privacyIDEA aux droits minimaux, restreint par des politiques d'administration.

## 2️⃣ Correspondance avec les fonctions CAS

| Fonction MIAM (CAS) | privacyIDEA | Point d'accès | Résultat |
| --- | --- | --- | --- |
| Lister les comptes TOTP | Lister les jetons | `GET /token/` (filtres `user`, `realm`, `serial`, `type`, `active`, pagination, tri) | Oui |
| Supprimer un compte TOTP | Supprimer un jeton | `DELETE /token/<série>` ou `DELETE /token/` avec `user` + `realm` | Oui |
| - | Désactiver / activer | `POST /token/disable`, `/token/enable` | Oui (nouveau) |
| - | Remettre à zéro le compteur d'échecs | `POST /token/reset` | Oui (nouveau) |
| - | Retirer l'assignation | `POST /token/unassign` | Oui (nouveau) |
| - | Défis en cours | `GET /token/challenges/`, `DELETE /token/challenges/transaction/<id>` | Oui (nouveau) |
| Journal d'activité | Journal d'audit privacyIDEA | `GET /audit/` (filtres par colonne, `timelimit`, pagination, export CSV) | Oui |
| Appareils de confiance | - | Rien de documenté (politique `remember_device` non étudiée) | **À confirmer** |
| Sessions SSO | - | privacyIDEA n'est pas un SSO | Non |

Les onglets « Appareils de confiance » et « Sessions SSO » n'ont donc pas d'équivalent : le module privacyIDEA a ses **propres pages** (jetons, défis en cours, journal d'audit) et réutilise les composants communs (tableau, recherche, tri, confirmations).

## 3️⃣ Authentification du BFF

- Le BFF s'authentifie avec `POST /auth` (compte de service). La réponse contient un **JWT**, valable une heure par défaut, qu'il faut renouveler avant expiration.
- **Relevé** : `POST /auth` répond avec le JWT dans le **corps** (`result.value.token`), et non dans un en-tête de réponse. Il est valable **3 600 s** (claims `username`, `realm`, `role`, `rights`, `exp`).
- Les appels suivants transmettent ce JWT dans l'en-tête `Authorization: <jwt>` (sans préfixe `Bearer`). Sans lui, l'API répond **401**. La documentation nomme l'en-tête `PI-Authorization` (`Authorization` accepté en secours) : le BFF utilise `Authorization`, vérifié sur la 3.13.3.
- Aucune clé d'API longue durée n'est documentée dans les pages étudiées.
- Les identifiants du compte de service sont fournis par variables d'environnement. Ils ne sont jamais écrits dans un fichier suivi par git.

## 4️⃣ Droits du compte de service

Les **politiques d'administration** de privacyIDEA (scope `admin`) permettent de séparer lecture et écriture, et de restreindre à des realms précis :

| Besoin MIAM | Droits privacyIDEA |
| --- | --- |
| Profil consultation | `tokenlist`, `auditlog`, `userlist`, `getchallenges` |
| Profil administrateur | en plus : `delete`, `disable`, `enable`, `reset`, `unassign` (`cancelchallenge` pour annuler un défi : à ne pas accorder à la lecture seule) |

> [!CAUTION]
> Tant qu'**aucune** politique d'administration n'existe, tout administrateur peut tout faire. Il faut créer ces politiques avant d'utiliser le compte de service.

Le BFF de MIAM applique **ses propres rôles** (consultation / administrateur, selon les groupes de l'utilisateur) avant tout appel. Le compte de service privacyIDEA est une seconde barrière, pas un remplacement.

## 5️⃣ Contrat de l'API relevé sur la version 3.13.3 (docker)

Toutes les réponses sont enveloppées dans `{ id, jsonrpc, result: { status, value }, signature, time, version, versionnumber }`. En cas d'erreur : `result.error { code, message }` avec `status: false`.

| Point d'accès | Contenu de `result.value` |
| --- | --- |
| `GET /token/` | `{ count, next, prev, tokens[] }` : `count` est le **total** (utile pour les compteurs avec `pagesize=1`) |
| Champs d'un jeton | `serial`, `tokentype` (`totp`, `hotp`…), `active`, `revoked`, `locked`, `failcount`, `maxfail`, `count`, `otplen`, `description`, `username`, `user_id`, `user_realm`, `realms[]`, `resolver`, `rollout_state`, `container_serial`, `tokengroup[]`, `info{ creation_date, assignment_date, count_auth, timeStep… }` |
| Filtres vérifiés | `type=totp`, `realm=…`, `user=…` (le total `count` suit le filtre) ; pagination `page`, `pagesize` ; tri `sortby`, `sortdir` |
| `GET /audit/` | `{ auditcolumns[], auditdata[], count, current, next, prev }` ; une entrée : `action`, `success` (0/1), `user`, `realm`, `serial`, `token_type`, `administrator`, `client`, `info`, `date`, `startdate`, `duration`… ; pagination `page`, `page_size`, `sortorder` ; `timelimit=1d` fonctionne |
| `GET /token/challenges/` | `{ challenges[], count, current, next, prev }` (vide tant qu'aucun défi n'est ouvert) |
| `GET /user/?realm=…` | **Tableau** de `{ username, userid, givenname, surname, email, phone, mobile, description, resolver, editable }` |
| `GET /realm/`, `GET /policy/` | Objet des realms (avec leurs résolveurs), tableau des politiques (vide sur une instance neuve) |

> [!NOTE]
> Les dates du journal (`2026-12-14T16:02:11.494627`) n'ont **pas de fuseau** ; celles des jetons (`creation_date`) sont en UTC avec décalage `+00:00`. Le module les normalise.

_
> [!NOTE]
> Toutes les entrées du journal d'audit portent leur propre signature (`sig_check`).\
> Le journal enregistre aussi les lectures du BFF (`GET /token/…`) : les appels de MIAM y apparaîtront sous le compte de service.

## 6️⃣ Routes du BFF

Le navigateur n'appelle jamais privacyIDEA : il passe par ces routes, qui exigent une session. Les lectures sont ouvertes aux profils administrateur **et** consultation ; les écritures (voir plus bas) au seul profil administrateur.

| Route du BFF | Appel privacyIDEA | Paramètres acceptés | Réponse (liste blanche) |
| --- | --- | --- | --- |
| `/bff/privacyidea/summary` | 3 × `GET /token/` (`pagesize=1`, total, `active=false`, `assigned=false`) + `GET /token/challenges/` | — | `{ tokens, disabled, unassigned, challenges }`, gardé 30 s |
| `/bff/privacyidea/audit-summary` | 3 × `GET /audit/` (`page_size=1` : total, `success=1`, `success=0`) | — | `{ total, success, failure }`, en cache 30 s |
| `/bff/privacyidea/tokens` | `GET /token/` | `page`, `pagesize` (1 à 100), `sortby` (`serial`, `tokentype`, `username`, `active`, `failcount`, `description`), `sortdir`, `serial` (« contient »), `user` (exact), `type`, `active`, `assigned` | `{ count, page, pagesize, tokens[] }` |
| `/bff/privacyidea/challenges` | `GET /token/challenges/` | — | `{ count, challenges[] }` |
| `/bff/privacyidea/audit` | `GET /audit/` | `page`, `pagesize`, `user`, `serial`, `action` (« contient »), `success` (0 ou 1) | `{ count, page, pagesize, entries[] }`, du plus récent au plus ancien |

**Ce que le BFF ne transmet jamais** : toute donnée de `info` autre que les trois dates, l'adresse IP et l'utilisateur HTTP du journal, les données et la session d'un défi.

**Relevé sur la 3.13.3** (confirmé avec des requêtes manuelles) :

- les filtres `serial` et `description` acceptent les jokers `*` ; `active=false|true` et `assigned=false|true` fonctionnent ; `type` et le tri `sortby` / `sortdir` aussi ;
- `user=<identifiant>` est exact. Avec `realm`, un utilisateur **inconnu** reçoit un **HTTP 400, erreur 904** : le BFF le traduit en liste vide ;
- le filtre `username=` est **ignoré** par privacyIDEA (il renvoie tous les jetons) : il ne faut pas s'en servir ;
- `info.last_auth` est présent **après une première authentification** du jeton ; avant, la colonne « dernière authentification » reste vide ;
- les dates du journal et des défis n'ont **pas de fuseau** (UTC) : le BFF ajoute `Z` ; celles des jetons ont déjà `+00:00`.

### Écritures

Elles portent toujours sur **un seul jeton, désigné par sa série exacte** : MIAM n'expose aucune action en masse, aucun joker, aucune action par utilisateur. Tout autre couple verbe / chemin est refusé (405) avant d'atteindre privacyIDEA.

| Route du BFF | Appel privacyIDEA | Entrée du journal MIAM |
| --- | --- | --- |
| `POST /bff/privacyidea/tokens/<série>/disable` | `POST /token/disable` (`serial`) | `PI_DISABLE_TOKEN` |
| `POST /bff/privacyidea/tokens/<série>/enable` | `POST /token/enable` | `PI_ENABLE_TOKEN` |
| `POST /bff/privacyidea/tokens/<série>/reset` | `POST /token/reset` (compteur d'échecs) | `PI_RESET_FAILCOUNT` |
| `POST /bff/privacyidea/tokens/<série>/unassign` | `POST /token/unassign` | `PI_UNASSIGN_TOKEN` |
| `DELETE /bff/privacyidea/tokens/<série>` | `DELETE /token/<série>` | `PI_DELETE_TOKEN` |

Chaîne de contrôles, dans l'ordre : limite de débit (celle de l'ouverture de session, 20 par minute), session, **profil administrateur** (403 sinon, sans aucun appel amont), série valide (`[A-Za-z0-9_.-]{1,64}`, 400 sinon), jeton retrouvé par sa série exacte (404 sinon), appel privacyIDEA, puis écriture dans le journal MIAM **uniquement après un succès** (l'acteur est l'utilisateur de la session, jamais une valeur du client). Si privacyIDEA répond « aucun jeton modifié », la réponse est 409 et rien n'est journalisé. Après un succès, les compteurs en cache sont invalidés.

Le journal MIAM (SQLite) a une colonne **`source`** (`cas` ou `privacyidea`) ; une base d'avant la 2.0.0 est migrée au démarrage, ses entrées deviennent `cas`. L'identifiant de l'utilisateur du jeton y est conservé comme nom affiché de la cible, comme l'identifiant d'un compte CAS.

**Non retenues** : la révocation (`revoke`, irréversible et rarement utile ici), l'annulation d'un défi (`cancelchallenge`), toute création ou assignation de jeton.

> [!IMPORTANT]
> Les écritures ne se testent **jamais** sur une instance qui contient de vrais jetons (recette ou production) : utiliser l'instance locale de test ([instance de test](../developpement/privacyidea-local.md)), dont les jetons sont fictifs. Elles sont vérifiées sur la 3.13.3 : chaque action renvoie « 1 jeton modifié » et l'état du jeton change bien (désactivation, activation, remise à zéro, retrait d'assignation, suppression).

## 7️⃣ Relevé sur la 3.14

Même structure de réponses que sur la 3.13.3 : l'enveloppe `result`, `count`, `tokens[]`, `auditdata[]` et les dates sont identiques, et l'en-tête `Authorization` est accepté. Constats :

- **Types de jetons** : `totp` **et `email`**. Un jeton `email` porte l'adresse de l'utilisateur dans `info.email` : le BFF ne transmet jamais `info`, seulement trois dates.
- **Realms** : `PRIVACYIDEA_REALM` doit désigner le realm qui contient les utilisateurs de MIAM (le realm par défaut du serveur peut être un autre).
- **Politiques d'administration** : tant qu'aucune politique de scope `admin` n'existe, tout administrateur peut tout faire (voir §4). Une politique d'authentification `challenge_response` fait apparaître des défis en cours.
- **Droits** : le compte de service doit disposer des actions du §4 ; `cancelchallenge` existe et n'est pas utilisé par MIAM.
- **Journal d'audit** : les lectures faites par un compte de service y figurent (action `GET /token/`, etc.), ainsi que les écritures de MIAM.
- **Certificat privé** : un serveur à certificat auto-signé, sans nom alternatif (SAN), refuse les clients qui le joignent par adresse IP. Le BFF se configure alors avec `PRIVACYIDEA_CA_FILE` (fichier PEM, que `privacyidea/exporter-certificat.cjs` peut enregistrer) et `PRIVACYIDEA_TLS_SERVERNAME` (le nom porté par le certificat) : l'adresse IP peut rester dans `PRIVACYIDEA_BASE_URL` sans jamais désactiver la vérification TLS ([Configuration](../exploitation/configuration.md)).

Le script `privacyidea/verifier-autre.cjs` rejoue ces vérifications (filtres, tri, pagination, dates, utilisateur inconnu) avec le client du BFF et n'écrit que des compteurs.

## 8️⃣ Points encore à confirmer

- **Contenu réel d'un défi en cours** : la liste était vide au moment des relevés ; les noms de champs (`transaction_id`, `timestamp`, `expiration`, `received_count`, `otp_valid`) suivent la documentation et restent à vérifier avec une politique `challenge_response`.
- Comportement avec **beaucoup** de jetons (pagination, tri) et avec plusieurs realms.
- **Appareils de confiance** : aucun mécanisme documenté (politique `remember_device` non étudiée).

## 9️⃣ Édition communautaire

D'après les sources consultées (PyPI, forum du projet), le logiciel est identique dans les éditions communautaire et Enterprise. L'édition Enterprise ajoute surtout le support, la garantie et quelques extensions. L'API décrite ici n'est donc pas réservée à l'édition Enterprise (sources indicatives, pas une matrice officielle).

## 🔟 Sources

- [Token endpoints](https://privacyidea.readthedocs.io/en/stable/modules/api/token.html)
- [Audit endpoints](https://privacyidea.readthedocs.io/en/stable/modules/api/audit.html)
- [Authentication endpoints](https://privacyidea.readthedocs.io/en/stable/modules/api/auth.html)
- [Politiques d'administration](https://privacyidea.readthedocs.io/en/stable/policies/admin.html)

## 📌 Pied de page

> [!NOTE]
> Ce document fait partie de la documentation de MIAM.\
> Toute suggestion d'amélioration est bienvenue.

🛟 [Changelog](../../CHANGELOG.md)

[Retour vers la page principale](../README.md)

> 🔚 -= Fin de la page =-
