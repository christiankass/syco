#!/bin/sh
# Prépare les dossiers en mémoire et la configuration, puis lance la commande du conteneur.
set -eu
mkdir -p storage/framework/cache/data storage/framework/sessions storage/framework/views
php artisan config:cache --quiet
php artisan route:cache --quiet
exec "$@"
