# API SYCO

Serveur Laravel 13. Il suit le contrat [docs/api/openapi.yaml](../docs/api/openapi.yaml) et utilise le schéma [database/](../database/01_schema.sql).

Déjà en place : connexion mobile et web, second facteur, appareils, organisations, accords, services, équipes, comptes, rôles, journal d'audit, rapports journaliers, validation, modèle de rapport, circuits, synchronisation, pièces jointes, messagerie en temps réel et notifications. Restent : tableaux de bord et exports.

## Installer

Il faut PHP 8.3 (avec `pdo_pgsql`, `redis`, `gd`, `exif` et `zip`), Composer, PostgreSQL 18 et Redis.

```bash
psql -U postgres -f ../database/00_roles.sql               # une seule fois, puis \password pour chaque rôle
psql -U postgres -c 'CREATE DATABASE syco OWNER syco_owner'
composer install
cp .env.example .env && php artisan key:generate
php artisan migrate --database=owner
php artisan syco:install admin@exemple.cd Prénom Nom       # crée le COUSP et affiche le lien du premier compte
php artisan serve
php artisan queue:work                                     # envoie les e-mails et les signaux, contrôle les pièces jointes
php artisan reverb:start                                   # temps réel, sur le port 8080
php artisan schedule:work                                  # rappels de rapport, nettoyage
```

Avec `MAIL_MAILER=log`, les e-mails sont écrits dans `storage/logs/laravel.log`.

Un super administrateur qui a perdu son téléphone : `php artisan syco:reset-two-factor adresse@exemple.cd`.

## Tester

```bash
psql -U postgres -c 'CREATE DATABASE syco_test OWNER syco_owner'
composer test        # efface syco_test à chaque lancement
composer analyse
vendor/bin/pint --test
```

Les tests se connectent avec `syco_app`, comme le serveur web. Chaque réponse est comparée au contrat OpenAPI.

## Règles pour la suite du code

- Une requête ouvre une transaction et y pose l'utilisateur et l'organisation (`OpenAccessContext`). Une réponse d'erreur annule tout.
- `users` et `organizations` ne sont pas isolées par la base. Lire un autre compte passe par `organization_members`, avec un filtre sur l'organisation.
- Une permission sensible (`AccessContext::SENSITIVE`) ne vaut que si le rôle porte sur toute l'organisation. Pour les autres, le code doit contrôler l'équipe ou le service.
- Une lecture de rapport passe par `ReportAccess::readable()` ou `find()`, qui contrôlent la portée des rôles. Ne jamais lire `daily_reports` autrement pour une autre personne que l'auteur.
- Une écriture envoyée par le téléphone porte le middleware `sync:` : sa première réponse est gardée 30 jours et renvoyée telle quelle.
- Un fichier reçu reste dans le dossier d'arrivée jusqu'à son contrôle (`VerifyMedia`). Lire un fichier passe par `MediaFiles::find()`, qui suit les droits du rapport ou de la conversation.
- La base ne montre à chacun que ses conversations. Les écritures passent par `Conversations`, qui prévient les membres avec `Signal`. Un signal ne contient jamais le texte d'un message.
- Une notification passe par `Notifications` : elle est écrite en base, signalée aux écrans ouverts, puis envoyée aux téléphones par `SendPush`. Son texte se compose à la lecture, dans la langue de la personne. `Push` n'envoie à Google et Apple que le type et le niveau, jamais un nom ni un contenu.
- Retirer un accès (jeton, compte, mot de passe) appelle `Realtime::disconnect()` : une connexion temps réel ouverte ne revérifie pas les droits seule.
- Toute action d'administration est inscrite au journal avec `Audit`.
- Les erreurs SQL sont journalisées sans leurs valeurs, qui peuvent contenir des données personnelles.
- Le serveur web ne reçoit jamais les accès `DB_OWNER_*`.
