# API

La spécification est dans [openapi.yaml](openapi.yaml) (OpenAPI 3.1). Elle décrit la connexion, les rapports, la validation, les fichiers, la synchronisation, la messagerie, les notifications, le pilotage et l'administration.

```bash
npx @redocly/cli lint docs/api/openapi.yaml            # contrôler
npx @redocly/cli build-docs docs/api/openapi.yaml      # produire une page HTML lisible
pip install pytest pyyaml && pytest docs/api           # comparer à la base de données
```

Les tests vérifient que l'API et la base utilisent les mêmes statuts, rôles, permissions, opérations de synchronisation et codes d'erreur.

## Envoyer un rapport écrit hors ligne

Le téléphone garde une file d'attente locale et la vide dans cet ordre :

1. `POST /media` déclare chaque fichier.
2. `PUT /reports/{id}` enregistre le texte et la liste des fichiers. Le texte arrive donc avant les photos.
3. `PATCH /media/{id}` envoie les morceaux. Après une coupure, `GET /media/{id}` donne la position de reprise.
4. `POST /media/{id}/complete` demande la vérification de l'empreinte et l'analyse antivirus.
5. `POST /reports/{id}/submit` soumet le rapport quand tous les fichiers sont `ready`.

| Réponse | Action de l'application |
|---|---|
| Pas de réponse, 5xx, 429 | Garder l'opération et réessayer plus tard avec la même `Idempotency-Key` ; attente de 5 s, doublée jusqu'à 15 min, avec une part aléatoire |
| 409 `REPORT_VERSION_CONFLICT` | Garder les deux textes et demander à l'agent de choisir |
| 409 `REPORT_DUPLICATE_DATE` | Ouvrir le rapport existant et proposer d'y reprendre le texte |
| 409 `REPORT_MEDIA_PENDING` | Terminer les fichiers cités, puis soumettre à nouveau |
| 409 `MEDIA_OFFSET_MISMATCH` | Reprendre à `received_bytes` |
| 422 | Arrêter les essais et montrer l'erreur à l'agent |
| 401 `UNAUTHENTICATED` | Demander la connexion, sans effacer la file |
| 401 `DEVICE_REVOKED` | Effacer la base locale |

Aucune donnée non envoyée n'est supprimée, sauf si l'appareil a été révoqué.

## Temps réel

Laravel Reverb envoie des signaux, jamais le texte d'un message : le client relit ensuite l'API, qui contrôle ses droits. Sans temps réel, ou après une coupure, il relit `GET /conversations/{id}/messages?after_seq=…` et `GET /sync/changes`.

Chacun n'a qu'un canal, `presence-user.{user_id}.{organization_id}`, autorisé par `POST /broadcasting/auth` pour l'organisation active. Quitter un groupe suffit donc pour ne plus rien en recevoir. L'occupation de ces canaux donne aussi la présence en ligne.

| Événement | Contenu | Le client relit |
|---|---|---|
| `message.created` | `conversation_id`, `seq` | les messages après le dernier connu |
| `conversation.updated` | `conversation_id` | la conversation ; 404 si la personne n'en fait plus partie |
| `receipts.updated` | `conversation_id`, `user_id`, `last_delivered_seq`, `last_read_seq` | rien : les accusés sont complets. Pas diffusé aux groupes de plus de 30 personnes |
| `notifications.updated` | rien | les notifications. Une notification de message n'a que `message.created` |

Un accès retiré (appareil, compte, mot de passe, second facteur) coupe les connexions ouvertes de la personne.

## Règles à tester dans le code

- La portée des rôles (équipe, service, organisation) sur chaque route, y compris les exports et les fichiers.
- Les droits d'administration d'un groupe, et la permission pour les messages urgents ou critiques.
- Les rubriques obligatoires à la soumission.
- L'interdiction d'attribuer un rôle plus élevé que le sien.
- `app.cross_read` activé seulement après contrôle de `reports.view_partners`, avec une trace dans le journal d'audit.
- 5 échecs de connexion par compte et par adresse IP, puis blocage temporaire.
