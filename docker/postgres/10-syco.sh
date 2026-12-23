#!/bin/bash
# Lancé une seule fois, à la création de la base : rôles, mots de passe et base vide.
set -euo pipefail
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -f /sql/00_roles.sql
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
  -v owner="$DB_OWNER_PASSWORD" -v app="$DB_APP_PASSWORD" -v worker="$DB_WORKER_PASSWORD" <<'SQL'
ALTER ROLE syco_owner PASSWORD :'owner';
ALTER ROLE syco_app PASSWORD :'app';
ALTER ROLE syco_worker PASSWORD :'worker';
CREATE DATABASE syco OWNER syco_owner;
REVOKE CONNECT ON DATABASE syco FROM PUBLIC;
GRANT CONNECT ON DATABASE syco TO syco_app, syco_worker;
SQL
