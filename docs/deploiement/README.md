# Plan de déploiement

Proposition du 23 décembre 2026. Les tailles et les délais sont des hypothèses à confirmer par un test de charge et par le COUSP.

## À décider par le COUSP

| Décision | Proposition |
|---|---|
| Lieu d'hébergement | En RDC, dans un centre de données avec énergie secourue, et une copie de sauvegarde sur un second site |
| Nom de domaine et compte d'envoi d'e-mails | Domaine institutionnel du COUSP |
| Perte de données acceptable | 15 minutes pour la base, 24 heures pour les fichiers |
| Délai de remise en service | 4 heures ouvrées |
| Durée de conservation des rapports, messages et journaux | À fixer avec un juriste ; rien n'est supprimé avant cette décision |
| Personne responsable de l'exploitation | Deux personnes formées, jamais une seule |

## Architecture

```mermaid
flowchart LR
  U[Web, Android, iOS] -->|HTTPS et WSS| N[Nginx]
  subgraph A[Serveur applicatif]
    N --> W[Next.js]
    N --> P[API Laravel]
    N --> R[Reverb]
    Q[Tâches Laravel et antivirus]
  end
  subgraph D[Serveur de données, sans accès Internet entrant]
    PG[(PostgreSQL 18)]
    RE[(Redis)]
    G[(Garage, fichiers S3)]
  end
  P --> PG & RE & G
  R --> RE
  Q --> PG & RE & G
  PG & G -->|chiffré| B[(Sauvegarde, second site)]
  Q -->|sans contenu sanitaire| F[FCM et APNs]
```

Les fichiers passent par Laravel, à une adresse chiffrée valable 5 minutes. Garage n'est donc jamais exposé.

| Environnement | Usage | Données |
|---|---|---|
| Développement | Poste du développeur | Fictives |
| Recette | Tests du COUSP et des partenaires, copie réduite de la production | Fictives, jamais une copie des vrais rapports |
| Production | Service réel | Réelles |

### Taille de départ

Hypothèse : 1 000 agents, un rapport par jour ouvré, 5 Mo de fichiers par rapport. Cela donne 5 Go par jour, soit environ 1,3 To par an.

| Serveur | Processeur | Mémoire | Disque |
|---|---|---|---|
| Applicatif | 4 cœurs | 16 Go, dont environ 4 Go pour l'antivirus | 100 Go SSD |
| Données | 4 cœurs | 16 Go | 200 Go SSD pour la base, 3 To en RAID 1 pour les fichiers |
| Sauvegarde, second site | 2 cœurs | 4 Go | 6 To |
| Recette | 4 cœurs | 8 Go | 200 Go SSD |

Avec un seul serveur de chaque type, une panne matérielle interrompt le service. Le travail hors ligne protège les agents pendant ce temps. Une base de secours en réplication pourra suivre si le COUSP exige une reprise plus rapide.

## Services Docker

| Service | Rôle | Point d'attention |
|---|---|---|
| `nginx` | HTTPS, en-têtes de sécurité, limites de débit | Envoie `/app` à Reverb avec `Upgrade` et `Connection`. Ne transmet pas `/apps`, réservé à l'API |
| `web` | Next.js | Aucun secret côté navigateur |
| `api` | Laravel, PHP-FPM | Compte `syco_app`. Laisser le compilateur JIT de PHP éteint (`opcache.jit=disable`) : il a fait tomber PHP 8.3 pendant les essais |
| `reverb` | WebSocket (`php artisan reverb:start`) | `REVERB_APP_SECRET` propre à chaque environnement. Extension `ext-uv` et limite de fichiers ouverts relevée au-delà d'environ 1 000 connexions |
| `worker` | Files, signaux temps réel, notifications, exports, images | Compte `syco_worker`, jamais exposé |
| `scheduler` | Rappels, archivage, nettoyage | Une seule instance |
| `clamav` | Analyse des fichiers reçus | Mise à jour quotidienne des signatures. `StreamMaxLength` au moins égal à la taille maximale d'un fichier |
| `postgres`, `redis`, `garage` | Données | Volumes persistants, réseau privé |

Les fichiers sont dans `docker/`, pour une recette sur un seul serveur : voir [Installer SYCO avec Docker](docker.md). GitHub construit les images et essaie l'ensemble à chaque changement, sans rien publier. Pour la production, elles seront étiquetées par numéro de version et figées par empreinte.

## Stockage des fichiers

Le cahier des charges prévoyait MinIO, dont le dépôt est archivé depuis avril 2026. **Garage** est proposé pour un hébergement interne : il est léger, maintenu, et gère les adresses signées, l'envoi en plusieurs parties et le chiffrement avec clé fournie par l'application.

Ses limites : pas de versions d'objets ni de verrouillage contre la suppression. La protection vient donc de la sauvegarde sur le second site. Un fichier vérifié n'est jamais réécrit par l'application.

| Autre choix | Quand le préférer |
|---|---|
| Service S3 géré par un hébergeur | Si le COUSP accepte cet hébergeur et son pays ; moins d'exploitation |
| Ceph | Si une équipe dédiée et au moins trois serveurs sont disponibles |

Les morceaux d'un envoi en cours sont dans un dossier (`MEDIA_INCOMING`) partagé entre `api`, `worker` et `scheduler`. Un fichier n'entre dans Garage qu'après contrôle de son empreinte, de son type réel et par l'antivirus. En production, `ANTIVIRUS` est obligatoire : sans réponse de ClamAV, les fichiers attendent.

L'application n'utilise que l'interface S3 : changer de produit revient à copier les fichiers et à modifier la configuration.

### Exports

Les exports PDF et Excel sont dans le dossier `exports/` du même espace et sont effacés après 24 heures. Un PDF se compose en mémoire : donner 1 Go au conteneur `worker` et lancer `php artisan queue:work --memory=1024`. Une base créée avant cette étape demande une fois `GRANT syco_app TO syco_worker`, déjà présent dans `database/00_roles.sql` : sans lui, aucun export n'aboutit. Les tâches abandonnées se lisent avec `php artisan queue:failed`.

## Base de données

1. Créer les rôles avec `00_roles.sql`, puis fixer leurs mots de passe avec `\password`.
2. Exécuter les migrations avec `syco_owner`, seulement pendant un déploiement.
3. Ne jamais donner `syco_owner` ou `syco_worker` au serveur web : ces comptes ignorent l'isolation des organisations.
4. Exiger SCRAM et TLS entre les serveurs.

## Sauvegardes et restauration

| Donnée | Outil | Rythme | Conservation |
|---|---|---|---|
| PostgreSQL | pgBackRest, chiffré | Complète le dimanche, différentielle chaque nuit, journaux en continu (`archive_timeout` de 5 min) | 5 semaines, puis une par mois pendant 12 mois |
| Fichiers | restic, chiffré | Chaque nuit | 30 jours, puis une par mois pendant 12 mois |
| Configuration et secrets | Coffre du COUSP | À chaque changement | Toutes les versions |

- Le serveur de production peut ajouter des sauvegardes au second site, mais pas les effacer.
- Les clés de chiffrement sont gardées hors des serveurs, par deux personnes.
- Chaque mois, une restauration complète est faite en recette isolée, puis effacée. Une sauvegarde jamais restaurée ne compte pas.
- `database/verifier_restauration.sh` compare la base restaurée à l'original, ligne par ligne.
- Le test de restauration contrôle le nombre de rapports et l'empreinte SHA-256 d'un échantillon de fichiers.

pgBackRest a annoncé son arrêt en avril 2026, puis sa reprise en mai avec plusieurs entreprises. Il est actif, avec une version publiée le 21 décembre 2026. Barman et WAL-G restent des solutions de repli.

## Sécurité

- [ ] Ports 80 et 443 seuls ouverts ; administration par VPN et clé SSH, sans mot de passe
- [ ] TLS 1.2 au minimum, HSTS, renouvellement automatique du certificat
- [ ] Disques chiffrés (LUKS) sur tous les serveurs
- [ ] Second facteur pour tous les administrateurs et coordonnateurs
- [ ] Secrets hors du dépôt et hors des images, différents entre recette et production
- [ ] Mises à jour de sécurité du système chaque semaine ; analyse des dépendances à chaque PR
- [ ] Base locale du téléphone chiffrée, clé dans le coffre du système, effacement à distance testé
- [ ] Aucun texte de rapport ni nom de patient dans les journaux techniques et les notifications push
- [ ] Test d'intrusion par un tiers avant l'ouverture aux partenaires

### Cadre légal

Le Code du numérique (ordonnance-loi n° 23/010 du 13 mars 2023) classe les données de santé parmi les données sensibles. Selon la synthèse de DLA Piper, il prévoit une déclaration des traitements et n'admet un transfert à l'étranger que vers un pays offrant une protection au moins équivalente ; l'autorité prévue par le Code n'est pas encore en place et l'ARPTIC en assure les tâches. **Un juriste doit confirmer ces points avant la mise en production**, y compris pour les notifications qui passent par Google et Apple.

## Supervision

| Signal | Alerte |
|---|---|
| Site et API testés chaque minute depuis l'extérieur | 3 échecs de suite |
| Dernière sauvegarde réussie | Plus de 26 heures |
| Archivage des journaux PostgreSQL | Retard de plus de 15 minutes |
| Espace disque | Plus de 80 % |
| Files de tâches | Plus ancienne tâche de plus de 5 minutes |
| Erreurs 5xx | Plus de 1 % sur 5 minutes |
| Connexions WebSocket | Plus de 80 % de la limite |
| Fichiers bloqués en `verifying` | Plus de 15 minutes |
| Certificat | Expire dans moins de 14 jours |

Les alertes partent par un canal indépendant de SYCO. L'outil de supervision tourne sur le serveur de sauvegarde.

## Mise à jour en production

1. La PR passe les tests, puis la version est essayée en recette.
2. Prévenir les utilisateurs si une coupure est prévue ; éviter la période de 16 h à 19 h, où les rapports arrivent.
3. Vérifier que la dernière sauvegarde a réussi.
4. Exécuter les migrations. Elles restent compatibles avec la version précédente du code.
5. Remplacer les conteneurs `api` et `web`, puis lancer `php artisan queue:restart` et `php artisan reverb:restart`.
6. Tester la connexion, un rapport avec photo, un message et une notification.
7. En cas d'échec, remettre l'étiquette précédente. La base n'est pas restaurée pour un simple retour du code.

L'API garde la version `/v1` tant que des téléphones l'utilisent. L'application mobile refuse de démarrer en ligne sous une version minimale, mais laisse toujours envoyer les rapports en attente.

## Applications mobiles

- Comptes Google Play et Apple Developer au nom du COUSP, pas d'un développeur.
- Clés de signature gardées dans le coffre du COUSP.
- Diffusion en test interne, puis à une équipe pilote, puis à tous.

## Notifications sur les téléphones

Facultatif au démarrage : sans ces comptes, l'application prévient seulement quand elle est ouverte. Le COUSP doit fournir :

| À fournir | Où l'obtenir | Où le mettre |
|---|---|---|
| `google-services.json` | Projet Firebase, application Android `cd.cousp.syco` | Compilation Android, `GOOGLE_SERVICES_JSON` |
| Clé JSON d'un compte de service | Même projet, « Comptes de service » | Serveur, `FIREBASE_CREDENTIALS` |
| Clé `.p8` pour APNs, son identifiant et celui de l'équipe | Compte Apple Developer, « Keys » | Serveur, `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` |
| « Push Notifications » activé pour `cd.cousp.syco` | Compte Apple Developer, « Identifiers » | Compilation iOS, `SYCO_IOS_PUSH=1` |

- La clé Firebase et la clé Apple sont des secrets : jamais dans le dépôt, lisibles par `api` et `worker` seulement.
- `worker` doit joindre `fcm.googleapis.com`, `oauth2.googleapis.com` et `api.push.apple.com` en HTTPS.
- `scheduler` envoie les rappels : s'il s'arrête plus de 2 heures, ceux de la période sont perdus.

## Mise en service

| Étape | Critère pour passer à la suite |
|---|---|
| Recette fonctionnelle | Les 18 critères du cahier des charges sont validés |
| Test de charge | 1 000 rapports envoyés en 30 minutes et 500 connexions WebSocket sans erreur |
| Pilote : une équipe du COUSP, deux semaines | Aucun rapport perdu, restauration réussie |
| Tout le COUSP | Moins de 2 % de demandes d'aide par jour |
| Un premier partenaire, puis les autres | Accord signé et isolation vérifiée avec son administrateur |

## Sources

Consultées le 23 décembre 2026 : [comparaison Ceph et Garage, LWN](https://lwn.net/Articles/1077739/), [compatibilité S3 de Garage](https://garagehq.deuxfleurs.fr/documentation/reference-manual/s3-compatibility/), [actualités pgBackRest](https://pgbackrest.org/news.html), [Reverb en production](https://laravel.com/docs/13.x/reverb), [protection des données en RDC, DLA Piper](https://www.dlapiperdataprotection.com/?c=CD&t=law).
