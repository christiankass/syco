#!/usr/bin/env bash
# Crée docker/.env avec des secrets neufs. Usage : ./preparer.sh syco.example.org
set -euo pipefail
cd "$(dirname "$0")"
domain=${1:?Usage : ./preparer.sh nom-de-domaine}
[ ! -e .env ] || { echo "docker/.env existe déjà : rien n'est changé." >&2; exit 1; }
umask 077
hex() { openssl rand -hex "$1"; }
sed -e "s|^DOMAIN=.*|DOMAIN=$domain|" \
    -e "s|^APP_KEY=.*|APP_KEY=base64:$(openssl rand -base64 32)|" \
    -e "s|^S3_ACCESS_KEY=.*|S3_ACCESS_KEY=GK$(hex 12)|" \
    -e "s|^S3_SECRET_KEY=.*|S3_SECRET_KEY=$(hex 32)|" \
    -e "s|^GARAGE_RPC_SECRET=.*|GARAGE_RPC_SECRET=$(hex 32)|" .env.example >.env
for name in REVERB_APP_SECRET POSTGRES_PASSWORD DB_OWNER_PASSWORD DB_APP_PASSWORD DB_WORKER_PASSWORD REDIS_PASSWORD GARAGE_ADMIN_TOKEN; do
  sed -i "s|^$name=.*|$name=$(hex 24)|" .env
done
mkdir -p tls push
echo "docker/.env est prêt. Reste à remplir : l'envoi des e-mails, et le certificat dans docker/tls/."
