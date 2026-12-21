#!/usr/bin/env bash
# Relève les réponses réelles de l'API privacyIDEA (lecture seule) pour fixer le contrat du module MIAM.
# Usage : privacyidea/releve-api.sh [dossier-de-sortie]   (défaut : privacyidea/releve/, ignoré par git)
# Les fichiers .json contiennent les VRAIES données de l'instance interrogée (noms d'utilisateurs, séries) :
# ne jamais les publier ni les committer. Le fichier structure.txt, lui, ne contient que les noms de champs,
# les types et les tailles de listes : c'est lui qu'on peut partager.
#
# Variables lues dans privacyidea/.env (toutes facultatives sauf le mot de passe) :
#   PI_BASE_URL   adresse de l'instance (défaut : http://127.0.0.1:<PI_HTTP_PORT>)
#   PI_REALM      realm à interroger (défaut : miam-test)
#   PI_ADMIN / PI_ADMIN_PASS   compte utilisé (lecture seule : seuls des GET sont émis)
#   PI_INSECURE=true   accepte un certificat TLS non reconnu (instance de PoC auto-signée)

set -uo pipefail

cd "$(dirname "$0")"
ENV_FILE="${PI_ENV_FILE:-autre.env}"   # fichier de variables (chemin relatif à privacyidea/), .env par défaut
[ -f "$ENV_FILE" ] || { echo "$ENV_FILE introuvable (copier .env.example)." >&2; exit 1; }

# Lecture sûre du .env : seules les lignes CLE=valeur des variables PI_* sont lues (rien n'est exécuté).
lire_env() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d '\r' | sed -E 's/^"(.*)"$/\1/; s/^\x27(.*)\x27$/\1/'; }
PI_HTTP_PORT=$(lire_env PI_HTTP_PORT); PI_ADMIN=$(lire_env PI_ADMIN); PI_ADMIN_PASS=$(lire_env PI_ADMIN_PASS)
PI_BASE_URL=$(lire_env PI_BASE_URL); PI_REALM=$(lire_env PI_REALM); PI_INSECURE=$(lire_env PI_INSECURE)
[ -n "$PI_ADMIN_PASS" ] || { echo "PI_ADMIN_PASS absent de privacyidea/.env." >&2; exit 1; }
BASE="${PI_BASE_URL:-http://127.0.0.1:${PI_HTTP_PORT:-8080}}"; BASE="${BASE%/}"
CURL_TLS=(); [ "$PI_INSECURE" = "true" ] && CURL_TLS=(-k)
OUT="${1:-releve}"; mkdir -p "$OUT"; REALM="${PI_REALM:-miam-test}"

JWT=$(curl "${CURL_TLS[@]}" -s -m 20 -X POST "$BASE/auth" --data-urlencode "username=${PI_ADMIN:-admin}" \
  --data-urlencode "password=${PI_ADMIN_PASS}" -D "$OUT/auth.entetes.txt" -o "$OUT/auth.json" \
  && grep -o '"token": *"[^"]*"' "$OUT/auth.json" | head -1 | sed 's/.*: *"//; s/"$//')
[ -n "$JWT" ] || { echo "Authentification refusée ou serveur injoignable ($BASE)." >&2; exit 1; }

# Le jeton ne doit jamais rester dans les relevés.
sed -i 's/"token": *"[^"]*"/"token": "<masqué>"/' "$OUT/auth.json"

lire() { # lire NOM CHEMIN
  curl "${CURL_TLS[@]}" -s -m 20 -H "Authorization: $JWT" "$BASE$2" -o "$OUT/$1.json" -w "%{http_code}  $2\n"
}
lire jetons-liste        "/token/?page=1&pagesize=15"
lire jetons-totp         "/token/?type=totp&realm=$REALM&pagesize=50&sortby=serial&sortdir=asc"
lire jetons-compteur     "/token/?pagesize=1"
lire defis               "/token/challenges/"
lire audit               "/audit/?page=1&page_size=15&sortorder=desc"
lire audit-fenetre       "/audit/?timelimit=1d&page_size=15"
lire utilisateurs        "/user/?realm=$REALM"
lire realms              "/realm/"
lire resolveurs          "/resolver/"
lire politiques          "/policy/"
lire systeme-version     "/system/"

# Structure seule (aucune valeur) : partageable.
if command -v node >/dev/null 2>&1; then
  node -e "
const fs=require('fs'),path=require('path');
const dir=process.argv[1];
const lignes=[];
const vue=(v,p,d)=>{if(d>6)return;if(Array.isArray(v)){lignes.push(p+' : liste['+v.length+']');if(v.length)vue(v[0],p+'[]',d+1)}else if(v&&typeof v==='object'){for(const k of Object.keys(v).sort())vue(v[k],p+'.'+k,d+1)}else lignes.push(p+' : '+(v===null?'null':typeof v))};
for(const f of fs.readdirSync(dir).filter(x=>x.endsWith('.json')).sort()){lignes.push('## '+f);try{const j=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));const r=j.result;lignes.push('status '+(r&&r.status));if(r&&r.error)lignes.push('erreur code '+r.error.code);vue(r&&r.value,'value',0)}catch{lignes.push('(non JSON)')}}
fs.writeFileSync(path.join(dir,'structure.txt'),lignes.join('\n')+'\n');
" "$OUT" && echo "Structure sans valeurs : $OUT/structure.txt"
fi

echo "Entêtes de /auth (cherche PI-Authorization et la durée du JWT) :"
grep -i "authorization\|set-cookie" "$OUT/auth.entetes.txt" | sed 's/\(authorization: \).*/\1<masqué>/I'

echo "Relevés écrits dans : $OUT/"
