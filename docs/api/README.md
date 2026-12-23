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

Laravel Reverb diffuse les événements ; l'API reste la source des données. Après une coupure, le client relit `GET /conversations/{id}/messages?after_seq=…` et `GET /sync/changes`. Les canaux sont autorisés par `POST /broadcasting/auth`.

| Canal | Événement | Contenu |
|---|---|---|
| `private-user.{user_id}` | `notification.created` | Notification |
| | `conversation.updated` | Identifiant, `last_message_seq`, nombre de non lus |
| | `media.updated` | Identifiant et `upload_status` |
| | `report.updated` | Identifiant, `status`, `version` |
| `presence-conversation.{conversation_id}` | `message.created` | Message complet |
| | `receipts.updated` | Personne, `last_delivered_seq`, `last_read_seq` |
| | `client-typing` | Saisie en cours, jamais enregistrée |

Une personne retirée d'un groupe est déconnectée du canal par le serveur. La présence en ligne vit dans Redis.

## Règles à tester dans le code

- La portée des rôles (équipe, service, organisation) sur chaque route, y compris les exports et les fichiers.
- Les droits d'administration d'un groupe, et la permission pour les messages urgents ou critiques.
- Les rubriques obligatoires à la soumission.
- L'interdiction d'attribuer un rôle plus élevé que le sien.
- `app.cross_read` activé seulement après contrôle de `reports.view_partners`, avec une trace dans le journal d'audit.
- 5 échecs de connexion par compte et par adresse IP, puis blocage temporaire.
