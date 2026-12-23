#!/usr/bin/env bash
# Sauvegarde une base, la restaure dans une base neuve, puis compare les deux. La base d'origine n'est que lue.
# Usage : PGHOST=… PGPORT=… PGUSER=postgres database/verifier_restauration.sh BASE
# Le compte doit être superutilisateur : la sécurité par ligne cacherait sinon des lignes à la sauvegarde.
# Les écritures doivent être arrêtées pendant l'essai, ou les nombres différeront.
set -euo pipefail
source_db=${1:?nom de la base}
copy="${source_db}_restauration"
work=$(mktemp -d)
created=
trap 'rm -rf "$work"; [ -z "$created" ] || dropdb "$copy"' EXIT

count() {   # nombre de lignes et empreinte du contenu de chaque table, puis nombre de règles et de déclencheurs
  psql -XAtq -v ON_ERROR_STOP=1 -d "$1" <<'SQL'
SET timezone = 'UTC';
SELECT format('SELECT %L, count(*), coalesce(md5(string_agg(md5(t::text), '''' ORDER BY md5(t::text))), ''-'') FROM %I.%I t;', tablename, schemaname, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
\gexec
SELECT 'règles de sécurité', count(*) FROM pg_policies;
SELECT 'déclencheurs', count(*) FROM pg_trigger WHERE NOT tgisinternal;
SELECT 'tables protégées', count(*) FROM pg_class WHERE relrowsecurity;
SELECT 'droits', md5(string_agg(relname || relacl::text, '' ORDER BY relname)) FROM pg_class WHERE relnamespace = 'public'::regnamespace;
SQL
}

pg_dump --format=custom --file="$work/base.dump" "$source_db"
createdb "$copy"   # échoue si une base de ce nom existe déjà : rien n'est écrasé
created=1
pg_restore --exit-on-error --dbname="$copy" "$work/base.dump"
count "$source_db" >"$work/avant"
count "$copy" >"$work/apres"
if diff "$work/avant" "$work/apres"; then
  echo "Restauration conforme : $(grep -c '|.*|' "$work/avant") tables, $(awk -F'|' 'NF == 3 { n += $2 } END { print n }' "$work/avant") lignes, $(du -h "$work/base.dump" | cut -f1) de sauvegarde."
  grep -E '^(users|daily_reports|report_sections|messages|media_files|audit_logs)\||^[^|]*\|[^|]*$' "$work/avant" | cut -d'|' -f1,2
else
  echo "Les deux bases diffèrent." >&2
  exit 1
fi
