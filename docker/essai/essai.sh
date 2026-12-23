#!/usr/bin/env bash
# Construit les images, lance tout SYCO sur cette machine avec des données fictives, vérifie, puis efface.
# Usage : docker/essai/essai.sh        GARDER=1 laisse les conteneurs en marche
set -euo pipefail
cd "$(dirname "$0")/.."
[ ! -e .env ] || { echo "docker/.env existe : cet essai effacerait une vraie installation. Arrêt." >&2; exit 1; }
export COMPOSE_PROJECT_NAME=syco-essai COMPOSE_FILE=compose.yaml:essai/compose.yaml
finish() {
  code=$?
  [ $code = 0 ] || { docker compose ps -a; docker compose logs --tail 60; }
  [ -n "${GARDER:-}" ] || { docker compose --profile outils down -v --remove-orphans; rm -rf .env tls push; }
  exit $code
}
trap finish EXIT

./preparer.sh localhost
sed -i -e 's/^HTTP_PORT=.*/HTTP_PORT=8080/' -e 's/^HTTPS_PORT=.*/HTTPS_PORT=8443/' -e 's/^MAIL_HOST=.*/MAIL_HOST=mailpit/' -e 's/^MAIL_PORT=.*/MAIL_PORT=1025/' -e 's/^VERSION=.*/VERSION=essai/' .env
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout tls/privkey.pem -out tls/fullchain.pem 2>/dev/null

[ -n "${SANS_CONSTRUIRE:-}" ] || docker compose build
docker compose run --rm migrate
docker compose up -d --wait --wait-timeout 900
link=$(docker compose exec -T api php artisan syco:install admin@example.org Awa Test | grep -o 'https://.*')
python3 essai/verifier.py "$link"

echo "Redémarrage complet : les données doivent rester."
docker compose down
docker compose up -d --wait --wait-timeout 900
python3 essai/verifier.py --apres
