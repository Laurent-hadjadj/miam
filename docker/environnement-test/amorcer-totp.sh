#!/usr/bin/env bash

# Enregistre les comptes TOTP de test dans MongoDB (équivalent d'une inscription
# Google Authenticator), pour se connecter sans passer par le QR code.
#
# À lancer quand MongoDB est démarré (docker compose up -d mongo cas).
# Environnement de test UNIQUEMENT : les secrets ci-dessous sont publics.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
export MSYS_NO_PATHCONV=1

# identifiant ; secret TOTP (base32) ; identifiant interne ; nom de l'appareil
COMPTES=(
  "sophie.petit-coeur;JBSWY3DPEHPK3PXP;1001;Poste de Sophie"
  "marc.lecoq;KRSXG5CTMVRXEZLU;1002;Poste de Marc"
  # Compte jetable : sert au test de suppression de e2e-stack (ne peut pas se connecter, pas de groupe)
  "paul.durand;MFRGGZDFMZTWQ2LK;1003;Poste de Paul"
)

# Remise à l'état documenté : supprime d'abord TOUS les appareils TOTP de ces
# utilisateurs (par exemple ceux enrôlés manuellement pendant un essai), sinon
# CAS affiche un écran de choix d'appareil.
IDENTIFIANTS=""
for compte in "${COMPTES[@]}"; do IDENTIFIANTS+="\"${compte%%;*}\","; done
docker compose exec -T mongo mongosh --quiet cas_gauth --eval "db.getCollection('MongoDbGoogleAuthenticatorRepository').deleteMany({ username: { \$in: [${IDENTIFIANTS%,}] } });" > /dev/null

for compte in "${COMPTES[@]}"; do
  IFS=';' read -r utilisateur secret id appareil <<< "$compte"
  docker compose exec -T mongo mongosh --quiet cas_gauth --eval "
  db.getCollection('MongoDbGoogleAuthenticatorRepository').updateOne(
    { _id: Long('${id}') },
    { \$set: { username: '${utilisateur}', secretKey: '${secret}', validationCode: NumberInt(123456), scratchCodes: [NumberInt(11111111)], registrationDate: new Date(), name: '${appareil}' } },
    { upsert: true });" > /dev/null
  echo "Compte TOTP enregistré : ${utilisateur} (secret ${secret})"
done
echo "Mots de passe et profils : voir docs/developpement/environnement-test-docker.md"
