# 🧪 Instance privacyIDEA de test

Cette page explique comment monter **une instance privacyIDEA CE locale** pour développer le module privacyIDEA de MIAM (branche `feature/2.0.0`, voir [Architecture 2.0.0](../architecture/architecture-2.0.0.md)).

> [!CAUTION]
> **Instance de test uniquement.** Base SQLite, HTTP simple, image communautaire non officielle : ne jamais l'utiliser en production, ni y mettre de vraies données.

## 1️⃣ Prérequis

| Outil | Version | Usage |
| --- | --- | --- |
| Docker | récent | Exécuter l'instance de test |
| Git Bash | - | Exécuter les scripts `privacyidea/*.sh` |

## 2️⃣ Image utilisée

privacyIDEA ne publie pas d'image Docker officielle. Le fichier compose utilise l'image communautaire `gpappsoft/privacyidea-docker`, **version figée** (par défaut `3.13.3`, variable `PI_VERSION`).

- C'est un projet tiers, **archivé** par son auteur : il n'est ni maintenu ni supporté. Il suffit pour un test local.
- Ne pas utiliser le tag `latest` : il peut correspondre à une préversion.
- Le build officiel se trouve dans le dépôt du projet privacyIDEA. Si l'image tierce disparaît, il faudra s'y référer.

## 3️⃣ Démarrer

```bash
cp privacyidea/.env.example privacyidea/.env     # puis remplacer toutes les valeurs « a_renseigner »
docker compose --env-file privacyidea/.env -f privacyidea/docker-compose.yml -p miam-pi up -d
```

- Le premier démarrage télécharge l'image, puis le serveur met quelques secondes à répondre.
- L'interface et l'API répondent sur `http://127.0.0.1:8080` (variable `PI_HTTP_PORT`). Le port est publié **uniquement sur la boucle locale**.
- Le compte administrateur est celui de `PI_ADMIN` / `PI_ADMIN_PASS`.
- Le volume `pidata` conserve la base SQLite et la clé de chiffrement (`enckey`). **Ne pas supprimer ce volume sans raison** : sans l'`enckey`, les données chiffrées sont perdues.
- Arrêter : `docker compose -p miam-pi down` (ajouter `-v` pour supprimer aussi les données de test).

> [!NOTE]
> `privacyidea/.env` est ignoré par git (règle `.env`). Les secrets ne se committent jamais. Il ne doit contenir que des lignes `CLE=valeur`. Les scripts ne lisent que les variables `PI_*` et n'exécutent rien.

## 4️⃣ Amorcer des données de test

```bash
privacyidea/amorcer.sh
```

Le script crée, via l'API :

- un résolveur et un realm `miam-test`, basés sur les utilisateurs système du conteneur (`daemon`, `bin`, `adm`) ;
- des jetons TOTP assignés, deux jetons non assignés et un jeton désactivé ;
- deux tentatives d'authentification en échec, qui alimentent le journal d'audit.

Le résolveur et le realm sont mis à jour sans doublon, mais **chaque exécution ajoute de nouveaux jetons**. Pour repartir de zéro : `docker compose -p miam-pi down -v`, puis relancer le compose et le script.

> [!WARNING]
> Les descriptions des jetons sont volontairement **sans accent** : sous Git Bash, un corps de requête non ASCII fait perdre le paramètre `type` et le jeton est créé en HOTP. Le script positionne aussi `MSYS_NO_PATHCONV=1`, sinon `/etc/passwd` est converti en chemin Windows.

## 5️⃣ Relever les réponses réelles de l'API

```bash
privacyidea/releve-api.sh [dossier]      # défaut : privacyidea/releve/ (ignoré par git)
```

Le script interroge en **lecture seule** les points d'accès utiles à MIAM (liste et compteur des jetons, défis en cours, journal d'audit, utilisateurs, realms, politiques) et enregistre chaque réponse JSON. Il affiche aussi les en-têtes de `/auth`, pour confirmer comment le JWT est transmis. Les jetons d'authentification sont masqués dans les fichiers.

Ces relevés servent à fixer le contrat du module (noms de champs, pagination, format des dates) et à écrire le serveur factice des tests. Ils contiennent des données de test : ne pas les publier.

## 5️⃣bis Interroger un serveur distant

Les scripts lisent `privacyidea/.env` par défaut. Pour un autre serveur, copier `privacyidea/autre.env.example` en `privacyidea/autre.env` (ignoré par git), le renseigner, puis :

```bash
PI_ENV_FILE=autre.env privacyidea/releve-api.sh      # réponses brutes + structure.txt (sans valeurs)
node privacyidea/verifier-autre.cjs                  # vérifie filtres, tri, pagination, dates (compteurs seulement)
```

`PI_INSECURE=true` accepte un certificat auto-signé pour ces deux scripts seulement. Seuls des `GET` sont émis. `structure.txt` et la sortie de `verifier-autre.cjs` ne contiennent aucune donnée personnelle ; les fichiers `*.json` du relevé, si : ne pas les partager.

## 5️⃣ter Tester les écritures

Les actions de MIAM sur un jeton (désactiver, activer, remettre à zéro, retirer l'assignation, supprimer) se testent **sur l'instance locale uniquement** : ses jetons sont fictifs et `amorcer.sh` les recrée à volonté. Il ne faut jamais les essayer sur un autre serveur ou sur le serveur de production.

1. Démarrer l'instance locale (section 3) et l'amorcer (section 4).
2. Dans le `.env` de la racine, pointer MIAM vers elle : `PRIVACYIDEA_BASE_URL=http://127.0.0.1:8080` (ou le port de `PI_HTTP_PORT` : sous Windows le 8080 est parfois occupé par un service système, `18080` convient alors), le compte `admin` de `privacyidea/.env`, et le realm `miam-test`. Aucune politique d'administration n'existe sur l'instance locale : le compte a tous les droits.
3. Se connecter à MIAM avec un profil administrateur, ouvrir `/privacyidea/tokens`, essayer chaque action, puis contrôler le résultat dans l'interface de privacyIDEA et dans le journal MIAM (colonne « Service »).

Ces parcours sont aussi rejoués automatiquement par `npm run e2e:stack` ([Tests e2e](test-e2e.md)).

### Sans Docker : serveur factice

Si Docker n'est pas disponible, `npm run privacyidea:factice` démarre sur `127.0.0.1:8080` un serveur qui imite les réponses de privacyIDEA dont MIAM a besoin, avec les cinq jetons fictifs des tests (`privacyidea/serveur-factice.cjs`). Il affiche les lignes à mettre dans le `.env` de la racine. Les données restent en mémoire : un redémarrage les remet à zéro. Il permet d'essayer l'interface, les confirmations et le journal, mais **ne remplace pas** un essai sur la vraie API : il ne révèle aucune différence de comportement de privacyIDEA.

## 6️⃣ Dépannage

| Symptôme | Cause probable |
| --- | --- |
| `docker compose` refuse de démarrer, « à renseigner » | `privacyidea/.env` absent ou incomplet |
| « Authentification refusée ou serveur injoignable » | Le conteneur n'a pas fini de démarrer (attendre quelques secondes), ou mauvais mot de passe |
| Le realm n'existe pas | Lancer `privacyidea/amorcer.sh` |
| Le conteneur redémarre en boucle, `KeyError: 'PI_ADDRESS'` dans les journaux | L'image ne définit pas `PI_ADDRESS` ni `PI_PORT` : ils sont fixés dans le compose |
| `docker` introuvable dans Git Bash | Docker Desktop est installé par utilisateur : utiliser le chemin complet de `docker.exe` |

## 📌 Pied de page

> [!NOTE]
> Ce document fait partie de la documentation de MIAM.\
> Toute suggestion d'amélioration est bienvenue.

🛟 [Changelog](../../CHANGELOG.md)

[Retour vers la page principale](../README.md)

> 🔚 -= Fin de la page =-
