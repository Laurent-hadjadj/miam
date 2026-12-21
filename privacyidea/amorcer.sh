#!/usr/bin/env bash
# Amorce l'instance privacyIDEA de TEST : realm « miam-test » (utilisateurs système du conteneur),
# quelques jetons TOTP (assignés et non assignés), un jeton désactivé et un défi en cours.
# Usage : privacyidea/amorcer.sh            (lit privacyidea/.env)
# Descriptions volontairement sans accent : un corps de requête non ASCII fait perdre le type du jeton (créé en HOTP) sous Git Bash.
# Les données créées sont fictives. Le résolveur et le realm sont mis à jour sans doublon, mais chaque exécution AJOUTE de nouveaux jetons : pour repartir de zéro, supprimer le volume (docker compose -p miam-pi down -v).
set -uo pipefail
# Git Bash (Windows) convertirait « /etc/passwd » en chemin Windows dans les arguments de curl.
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")"
ENV_FILE="${PI_ENV_FILE:-.env}"   # fichier de variables (chemin relatif à privacyidea/), .env par défaut
[ -f "$ENV_FILE" ] || { echo "$ENV_FILE introuvable (copier .env.example)." >&2; exit 1; }
# Lecture sûre du .env : seules les lignes CLE=valeur des variables PI_* sont lues (rien n'est exécuté).
lire_env() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d '\r' | sed -E 's/^"(.*)"$/\1/; s/^\x27(.*)\x27$/\1/'; }
PI_HTTP_PORT=$(lire_env PI_HTTP_PORT); PI_ADMIN=$(lire_env PI_ADMIN); PI_ADMIN_PASS=$(lire_env PI_ADMIN_PASS)
[ -n "$PI_ADMIN_PASS" ] || { echo "PI_ADMIN_PASS absent de privacyidea/.env." >&2; exit 1; }
BASE="http://127.0.0.1:${PI_HTTP_PORT:-8080}"
REALM="miam-test"; RESOLVER="miam-test-systeme"

appel() { # appel METHODE CHEMIN [données curl...]
  local m="$1" p="$2"; shift 2
  curl -s -m 20 -X "$m" -H "Authorization: $JWT" "$BASE$p" "$@"
}

JWT=$(curl -s -m 20 -X POST "$BASE/auth" --data-urlencode "username=${PI_ADMIN:-admin}" \
  --data-urlencode "password=${PI_ADMIN_PASS}" | grep -o '"token": *"[^"]*"' | head -1 | sed 's/.*: *"//; s/"$//')
[ -n "$JWT" ] || { echo "Authentification refusée ou serveur injoignable ($BASE)." >&2; exit 1; }
echo "Authentifié (JWT obtenu)."

echo "-- Résolveur et realm"
appel POST "/resolver/$RESOLVER" -d "type=passwdresolver" -d "fileName=/etc/passwd" | head -c 200; echo
appel POST "/realm/$REALM" -d "resolvers=$RESOLVER" | head -c 200; echo

echo "-- Jetons TOTP"
for u in daemon bin adm; do
  appel POST "/token/init" -d "type=totp" -d "genkey=1" -d "user=$u" -d "realm=$REALM" \
    -d "description=Jeton de test ($u)" | head -c 120; echo
done
# Deux jetons non assignés et un jeton désactivé.
for i in 1 2; do appel POST "/token/init" -d "type=totp" -d "genkey=1" -d "description=Non assigne $i" | head -c 120; echo; done
SERIE=$(appel POST "/token/init" -d "type=totp" -d "genkey=1" -d "user=bin" -d "realm=$REALM" -d "description=A desactiver" \
  | grep -o '"serial": *"[^"]*"' | head -1 | sed 's/.*: *"//; s/"$//')
[ -n "$SERIE" ] && appel POST "/token/disable" -d "serial=$SERIE" | head -c 120 && echo

echo "-- Tentatives d'authentification (alimentent le journal d'audit)"
for u in daemon bin; do
  curl -s -m 20 -X POST "$BASE/validate/check" --data-urlencode "user=$u" --data-urlencode "realm=$REALM" \
    --data-urlencode "pass=000000" | head -c 160; echo
done
echo "Terminé. Étape suivante : privacyidea/releve-api.sh"
