# 🐳 Environnement de test complet (CAS, MongoDB, MIAM)

Cette page explique comment monter en **une commande** un environnement de test : un serveur **Apereo CAS 7.3.9** avec MFA TOTP stocké dans **MongoDB**, et **MIAM** construit depuis ce dépôt. privacyIDEA s'y ajoute en option ([Instance privacyIDEA de test](privacyidea-local.md)).

> [!CAUTION]
> **Environnement de test uniquement.** Comptes statiques fictifs, HTTP sans TLS, chiffrement CAS désactivé, secrets publics : ne jamais l'utiliser en production, ni y mettre de vraies données.

Le dépôt fournit tout ce qui est propre à MIAM, **prêt à l'emploi et avec des valeurs de test** : le fichier de service CAS, le `application.yml` de CAS, le déclencheur MFA, les attributs des comptes de test et les variables de MIAM. Il ne fournit **pas** le serveur CAS lui-même : vous devez compiler votre propre serveur CAS `cas.war` (voir §2).

## 1️⃣ Fichiers fournis (dossier `docker/environnement-test/`)

| Fichier | Rôle |
| --- | --- |
| `cas/services/MIAM-999.json` | **Fichier de service CAS** prêt à l'emploi : MFA TOTP obligatoire, libération de `memberOf`. Copie de [`cas/services/MIAM-999.json`](../../cas/services/MIAM-999.json) dont seul le `serviceId` est élargi à `http://localhost:<port>` |
| `cas/config/application.yml` | **Configuration CAS** prête à l'emploi : comptes de test, MFA TOTP et appareils de confiance dans MongoDB, API Actuator pour MIAM. Chemins et adresse de MongoDB réglables par variables d'environnement |
| `cas/config/mfa-trigger.groovy` | Déclencheur MFA : tout compte portant `memberOf` passe par le TOTP, comme en production |
| `cas/config/attributs-test.json` | Groupes (`memberOf`) de chaque compte de test, donc le profil MIAM |
| `miam.env` | **Variables de MIAM** prêtes à l'emploi (CAS, compte Actuator, groupes autorisés) |
| `docker-compose.yml` | `mongo`, `cas` (exécute votre war monté) et `miam` (construit depuis le `Dockerfile` de la racine) |
| `amorcer-totp.sh` | Inscrit les comptes TOTP de test dans MongoDB, sans passer par le QR code |
| `.env.example` | Seules valeurs propres à votre poste : chemin du war CAS, ports, identifiants privacyIDEA |

## 2️⃣ Prérequis

| Élément | Détail |
| --- | --- |
| Docker | Docker Desktop récent, avec Compose v2 |
| Ports libres | 8083 (CAS) et 8081 (MIAM) sur la boucle locale |
| **`cas.war` 7.3.9** | Que **vous compilez** (overlay CAS), avec les modules ci-dessous. Il est **monté** dans le conteneur (`CAS_WAR_PATH`) et n'est jamais copié dans le dépôt (plus de 200 Mo) |

Modules `org.apereo.cas` à inclure dans votre build (version 7.3.9) :

| Module | Pourquoi |
| --- | --- |
| `cas-server-support-json-service-registry` | Lecture du fichier de service `MIAM-999.json` |
| `cas-server-support-gauth` et `cas-server-support-gauth-core` | MFA TOTP (Google Authenticator) |
| `cas-server-support-gauth-mongo` | Comptes TOTP dans MongoDB |
| `cas-server-support-trusted-mfa` et `cas-server-support-trusted-mfa-mongo` | Appareils de confiance, dans MongoDB |
| `cas-server-support-reports` | Points d'accès Actuator lus par MIAM (`ssoSessions`, `gauthCredentialRepository`, `multifactorTrustedDevices`) |
| `cas-server-core-scripting` | Moteur Groovy du déclencheur MFA (sans lui le script est ignoré, sans erreur) |

L'authentification par comptes statiques (`cas.authn.accept.users`) et le dépôt d'attributs JSON sont fournis par le build de référence ; si votre build les omet, CAS refusera de démarrer et le journal l'indiquera.

## 3️⃣ Démarrage

```bash
cd docker/environnement-test
cp .env.example .env          # puis renseigner CAS_WAR_PATH (chemin absolu de votre cas.war)
docker compose up -d mongo cas
bash amorcer-totp.sh          # inscrit les comptes TOTP de test (idempotent)
docker compose up -d --build miam
```

CAS met environ 70 secondes à démarrer ; MIAM n'est lancé qu'une fois CAS en bonne santé.

| Service | Adresse | Rôle |
| --- | --- | --- |
| MIAM | `http://localhost:8081` | Application |
| CAS | `http://localhost:8083/sso` | Authentification, MFA TOTP, API Actuator |
| MongoDB | réseau Docker seulement | Comptes TOTP et appareils de confiance de CAS |

Arrêt : `docker compose down` (ajouter `-v` pour effacer MongoDB et le journal de MIAM).

## 4️⃣ Comptes de test

| Identifiant | Mot de passe | Secret TOTP (base32) | Profil MIAM |
| --- | --- | --- | --- |
| `sophie.petit-coeur` | `MotDePasse-Test-1` | `JBSWY3DPEHPK3PXP` | **Administrateur** (groupe `GRP_MIAM_ADMIN`) : lecture, suppression, journal |
| `marc.lecoq` | `MotDePasse-Test-2` | `KRSXG5CTMVRXEZLU` | **Consultation** (groupe `GRP_MIAM_CONSULT`) : lecture seule |

Compte technique de l'API Actuator (lu par MIAM) : `svc-miam-test` / `Actuator-Test-1`.

**Se connecter :**

1. Ouvrir `http://localhost:8081`, cliquer sur **Se connecter**.
2. Saisir l'identifiant et le mot de passe.
3. Saisir le code TOTP à 6 chiffres : ajouter le secret à une application TOTP, ou le calculer (ci-dessous).
4. CAS propose d'enregistrer l'appareil : choisir **Passer**.

Calculer le code courant sans application (remplacer le secret) :

```bash
SECRET=JBSWY3DPEHPK3PXP node -e "const c=require('crypto');const A='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let b='';for(const x of process.env.SECRET)b+=A.indexOf(x).toString(2).padStart(5,'0');const k=Buffer.from(b.match(/.{8}/g).map(x=>parseInt(x,2)));const m=Buffer.alloc(8);m.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const h=c.createHmac('sha1',k).update(m).digest();const o=h[19]&15;console.log(String((h.readUInt32BE(o)&0x7fffffff)%1e6).padStart(6,'0'))"
```

**Tester l'enrôlement ou les appareils de confiance :**

- **Enrôlement (QR code).** Les comptes de test sont déjà enrôlés, donc CAS ne propose pas l'inscription. Dans MIAM, connecté en administrateur, supprimer le compte TOTP (icône corbeille de l'onglet *Comptes TOTP*) : à la connexion suivante, CAS propose l'enrôlement avec un QR code. Pour revenir aux secrets documentés : `bash amorcer-totp.sh`.
- **Appareil de confiance.** Il n'apparaît dans l'onglet *Appareils de confiance* que si, à l'étape 4, vous choisissez **Enregistrer** au lieu de **Passer**.

> [!NOTE]
> Le déclencheur Groovy est nécessaire : avec le seul fichier de service, CAS 7.3.9 n'applique pas le MFA dans cette configuration et la connexion se fait sans code TOTP.

MIAM joint le serveur CAS par le réseau Docker (`http://cas:8083/sso`) alors que le navigateur le joint sur `localhost:8083` : c'est le rôle de `CAS_BASE_URL` et de `CAS_PUBLIC_ORIGIN` ([Configuration](../exploitation/configuration.md)).

## 5️⃣ Utiliser ces fichiers hors de Docker

- **CAS lancé sur votre poste** : le `application.yml` lit `CAS_TEST_CONFIG_DIR`, `CAS_TEST_SERVICES_DIR`, `MONGO_HOST` et `MONGO_PORT`, avec les valeurs du conteneur par défaut. Exemple : `CAS_TEST_CONFIG_DIR=/chemin/cas/config CAS_TEST_SERVICES_DIR=/chemin/cas/services MONGO_HOST=127.0.0.1 java -Dcas.standalone.configurationDirectory=/chemin/cas/config -jar cas.war`.
- **BFF de MIAM lancé sur votre poste** : `node --env-file=docker/environnement-test/miam.env server/index.js`, en remplaçant `CAS_BASE_URL` par `http://localhost:8083/sso`.

## 6️⃣ Ajouter privacyIDEA

1. Démarrer l'instance de test ([Instance privacyIDEA de test](privacyidea-local.md)) : elle écoute sur la boucle locale de l'hôte (`PI_HTTP_PORT`).
2. Dans `docker/environnement-test/.env` :

   ```bash
   MIAM_MODULES=cas,privacyidea
   PRIVACYIDEA_BASE_URL=http://host.docker.internal:18080
   PRIVACYIDEA_USERNAME=<compte administrateur de l'instance de test>
   PRIVACYIDEA_PASSWORD=<son mot de passe>
   PRIVACYIDEA_REALM=<realm de l'instance de test>
   ```

3. Relancer MIAM : `docker compose up -d miam`.

> [!WARNING]
> Si le port 8080 est déjà pris par un service Windows (`svchost`), utiliser un autre port pour privacyIDEA (par exemple `PI_HTTP_PORT=18080`).

## 7️⃣ Lancer les tests e2e sur cet environnement

`npm run e2e:stack` (voir [Tests e2e](test-e2e.md)) se connecte avec les deux comptes, remet d'abord les comptes TOTP à l'état documenté (`amorcer-totp.sh`) et, si MIAM tourne avec `MIAM_MODULES=cas,privacyidea`, teste aussi privacyIDEA. Les tests de privacyIDEA sautent d'eux-mêmes sinon.

## 8️⃣ Limites connues

- **Pas de TLS, pas d'annuaire.** Les comptes sont statiques et les groupes viennent d'un fichier JSON : l'environnement ne teste ni LDAP ni la lecture réelle de `memberOf`.
- **Avertissement au démarrage de CAS** sur `management.endpoint.*.enabled` : propriétés dépréciées, sans effet sur le fonctionnement.
- **Version de CAS.** Elle dépend du war que vous montez. La compatibilité de MIAM est vérifiée avec CAS 6.6.15.2 et 7.3.9 ([Intégration CAS](../architecture/integration-cas.md)) ; ces fichiers ont été vérifiés avec la 7.3.9.
