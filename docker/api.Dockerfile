# Serveur Laravel. La même image sert à api, worker, scheduler, reverb et migrate : seule la commande change.
# docker build -f docker/api.Dockerfile .
FROM composer:2 AS vendor
WORKDIR /app
COPY api/composer.json api/composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --ignore-platform-reqs
COPY api .
RUN composer dump-autoload --no-dev --optimize --classmap-authoritative --no-scripts

FROM php:8.3-fpm-trixie
RUN apt-get update \
 && apt-get install -y --no-install-recommends libpq5 libpng16-16t64 libjpeg62-turbo libwebp7 libfreetype6 libzip5 \
      libpq-dev libpng-dev libjpeg62-turbo-dev libwebp-dev libfreetype-dev libzip-dev $PHPIZE_DEPS \
 && docker-php-ext-configure gd --with-jpeg --with-webp --with-freetype \
 && docker-php-ext-install -j"$(nproc)" pdo_pgsql gd exif zip pcntl opcache \
 && pecl install redis \
 && docker-php-ext-enable redis \
 && apt-get purge -y libpq-dev libpng-dev libjpeg62-turbo-dev libwebp-dev libfreetype-dev libzip-dev $PHPIZE_DEPS \
 && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/* /tmp/pear
COPY docker/php.ini /usr/local/etc/php/conf.d/syco.ini
COPY docker/fpm.conf /usr/local/etc/php-fpm.d/zz-syco.conf
COPY docker/api-entrypoint.sh /usr/local/bin/syco-entrypoint
COPY database/*.sql /app/database/
COPY --from=vendor /app /app/api
WORKDIR /app/api
# Seuls ces dossiers s'écrivent ; le reste de l'image est en lecture seule (compose.yaml)
RUN chmod 755 /usr/local/bin/syco-entrypoint \
 && mkdir -p /data/incoming bootstrap/cache storage/app storage/logs storage/framework/cache/data storage/framework/sessions storage/framework/views \
 && chown -R www-data:www-data /data/incoming bootstrap/cache storage
USER www-data
ENTRYPOINT ["syco-entrypoint"]
CMD ["php-fpm"]
