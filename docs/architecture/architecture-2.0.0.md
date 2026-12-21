# 🏗️ Architecture 2.0.0

La version 2.0.0 ajoute **privacyIDEA CE** comme seconde source de données, à côté de CAS Apereo. Correspondance des fonctions et contrat de l'API : [Intégration privacyIDEA](integration-privacyidea.md). Versions vérifiées : CAS 6.6.15.2 et 7.3.9, privacyIDEA 3.13.3 et 3.14.

## 1️⃣ Principes

1. Le **CAS reste le socle.** La connexion des utilisateurs passe toujours par le serveur CAS (CAS + TOTP). La solution privacyIDEA n'est jamais utilisable sans un accès CAS.
2. **Modules choisis au déploiement.** Variable `MIAM_MODULES` : `cas` (par défaut, comportement de la version 1.x) ou `cas,privacyidea` pour les deux. Le BFF refuse de démarrer si `privacyidea` est activé sans sa configuration.
3. **Compatibilité.** Sans configuration nouvelle, MIAM se comporte comme en version 1.x.
4. **Pannes isolées.** Un module injoignable ne bloque ni l'autre ni l'application.

## 2️⃣ Navigation

| Modules actifs | Page d'arrivée |
| --- | --- |
| `cas` seul | Directement la page de gestion CAS (comme en version 1.x) |
| `cas,privacyidea` | Page de synthèse : une carte par module avec ses compteurs ; un clic ouvre la page de gestion du module |

- Les cartes se chargent indépendamment : en cas d'erreur, la carte concernée affiche l'erreur et l'autre reste utilisable.
- Les compteurs sont mis en cache quelques dizaines de secondes côté BFF.
- Routes : `/synthese`, `/cas/users`, `/cas/users/:username`, `/privacyidea/tokens`, `/privacyidea/challenges` et `/privacyidea/audit`. Dans la barre d'outils, le bouton **CAS** ouvre la gestion des comptes TOTP, des appareils de confiance et des sessions SSO. Les adresses de la version 1.x `/users` et `/users/:username` **redirigent** vers `/cas/...` pour ne pas casser les favoris.
- `/journal` (journal d'activité de MIAM) et `/informations` restent à la racine : ce sont des pages communes aux modules, pas des pages pour le serveur CAS.

## 3️⃣ BFF

- Un **module par fournisseur**, dans `server/modules/`. Au démarrage, seuls les modules actifs sont chargés. Le module CAS (`server/modules/cas.js`) garde le relais **`/api`** de la version 1.x, inchangé, pour ne casser ni le front, ni les tests, ni la configuration des reverse proxys. Le module privacyIDEA a ses routes sous `/bff/privacyidea/*`.
- Les routes communes restent `/bff/session`, `/bff/logout` et `/bff/audit-log`.
- Les modules actifs sont exposés au front par `/env.js` (liste de noms, jamais de secret) pour masquer ce qui n'est pas déployé.
- **Rôles** : consultation / administrateur, issus des groupes de l'utilisateur, appliqués par le BFF aux deux modules.
- **Journal d'activité MIAM** : unique, avec une colonne « source » (CAS ou privacyIDEA).
- Secrets du compte de service privacyIDEA : variables d'environnement uniquement.

## 4️⃣ Pages privacyIDEA

Chaque page affiche ses compteurs, puis la recherche, puis des **onglets** (Jetons, Défis en cours, Journal d'audit) au-dessus du tableau, comme sur la page CAS.

| Page | Contenu |
| --- | --- |
| Jetons | Compteurs (jetons, désactivés, non assignés, défis en cours) ; liste paginée, recherche par série, tri, filtre de statut. Actions par icône avec infobulle, dans quatre emplacements fixes : désactiver / activer, remettre à zéro le compteur d'échecs, retirer l'assignation, supprimer. Elles sont réservées au profil administrateur et demandent une confirmation |
| Défis en cours | Liste en lecture seule (l'annulation d'un défi n'est pas proposée) |
| Journal d'audit | Journal d'audit privacyIDEA en lecture, avec les compteurs Entrées, Succès et Échecs |

Les composants de tableau, de recherche, de tri et de confirmation sont partagés avec les pages CAS. Les actions des deux modules sont inscrites au **journal de MIAM**, dans lequel la colonne Service distingue CAS et privacyIDEA.

## 5️⃣ Étapes de réalisation

| Étape | Contenu | État |
| --- | --- | --- |
| 1 | Instance locale de test, amorçage, relevé des réponses réelles de l'API | Fait : [Instance de test](../developpement/privacyidea-local.md) |
| 2 | Refonte sans changement de comportement : modules BFF, `MIAM_MODULES`, routes `/cas/...`, page de synthèse | Fait |
| 3 | privacyIDEA en lecture seule (jetons, défis, journal d'audit) et serveur factice pour les tests | Fait, vérifié sur une instance réelle ([routes du BFF](integration-privacyidea.md)) |
| 4 | Actions sur un jeton et journal MIAM avec colonne `source` | Fait, vérifié sur l'instance locale de test ([écritures](integration-privacyidea.md)) |
| 5 | Environnement de test Docker complet, documentation, tests e2e sur l'environnement réel | Fait : [Environnement de test complet](../developpement/environnement-test-docker.md), [Tests e2e](../developpement/test-e2e.md) |

## 6️⃣ Décisions

- **Numéro de version : 2.0.0.** C'est une version majeure : nouvelle navigation, routes `/cas/...`, nouveau module. Les anciennes adresses redirigent et CAS reste le comportement par défaut, ce qui limite la casse pour les déploiements existants.
- **Liaison compte CAS / utilisateur privacyIDEA** : un realm fixe (`PRIVACYIDEA_REALM`). Une correspondance configurable reste possible plus tard si un besoin apparaît.

## 📌 Pied de page

> [!NOTE]
> Ce document fait partie de la documentation de MIAM.\
> Toute suggestion d'amélioration est bienvenue.

🛟 [Changelog](../../CHANGELOG.md)

[Retour vers la page principale](../README.md)

> 🔚 -= Fin de la page =-
