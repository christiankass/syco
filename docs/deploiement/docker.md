# Installer SYCO avec Docker

Pour l'environnement de recette, sur un seul serveur. Tout est dans le dossier `docker/`. Rien n'est encore installé : le serveur et le nom de domaine sont à choisir par le COUSP. La production, sur deux serveurs, suit le [plan de déploiement](README.md).

## Avant de commencer

- Un serveur Linux avec Docker et Docker Compose, 8 Go de mémoire (l'antivirus en prend jusqu'à 3) et les ports 80 et 443 ouverts.
- Un nom de domaine qui pointe vers ce serveur, et son certificat.
- Un compte d'envoi d'e-mails : les invitations et les mots de passe oubliés en dépendent.

## Installation

```bash
cd docker
./preparer.sh syco.example.org          # crée .env avec des secrets neufs
nano .env                               # lignes MAIL_…
cp …/fullchain.pem …/privkey.pem tls/
docker compose build
docker compose run --rm migrate         # crée la base
docker compose up -d --wait
docker compose exec api php artisan syco:install adresse@example.org Prénom Nom
```

La dernière commande crée le premier administrateur et affiche le lien où choisir son mot de passe.

Garder une copie de `.env` dans le coffre du COUSP. Sans `APP_KEY`, les seconds facteurs enregistrés ne se lisent plus. Les mots de passe de la base sont posés à sa création : les changer ensuite dans `.env` ne suffit pas, il faut aussi `ALTER ROLE`.

## Tous les jours

| Besoin | Commande, dans `docker/` |
|---|---|
| État des services | `docker compose ps` |
| Journaux | `docker compose logs -f --tail 100 api worker` |
| Tâches abandonnées | `docker compose exec worker php artisan queue:failed` |
| Téléphone du second facteur perdu | `docker compose exec api php artisan syco:reset-two-factor adresse@example.org` |
| Certificat renouvelé dans `tls/` | `docker compose exec nginx nginx -s reload` |
| Sauvegarde de la base | `docker compose exec -T postgres pg_dump -U postgres -Fc syco > syco.dump` |

`docker compose down` arrête tout et garde les données. **`docker compose down -v` efface les données.**

## Mise à jour

```bash
git pull
# changer VERSION dans .env, pour pouvoir revenir à la version précédente
docker compose build
docker compose run --rm migrate
docker compose up -d --wait
```

## Ce que chaque conteneur peut faire

- `api` et `reverb` utilisent `syco_app`, soumis à l'isolation des organisations. `worker` et `scheduler` utilisent `syco_worker`. Le compte propriétaire n'est donné qu'à `migrate`, le temps d'une mise à jour.
- Seul `nginx` est ouvert vers l'extérieur. La base, Redis et Garage n'ont pas accès à Internet.
- Les conteneurs de l'application ne tournent pas en administrateur, et leur disque est en lecture seule.

## Vérifier les images

`docker/essai/essai.sh` construit les images, lance l'ensemble avec des données fictives, le vérifie de bout en bout (site, connexion, second facteur, antivirus, Garage, exports, e-mails, temps réel, cloisonnement), le redémarre, puis efface tout. GitHub le lance à chaque changement de `docker/`. Les images ne sont publiées nulle part.

Ne pas le lancer sur un serveur installé : il s'arrête de lui-même s'il trouve `docker/.env`.

## Pas encore couvert

Les sauvegardes automatiques vers un second site, la supervision et le renouvellement du certificat dépendent de l'hébergement choisi.
