# Conception technique

| Document | Contenu |
|---|---|
| [diagrammes.md](diagrammes.md) | Diagrammes UML : cas d'utilisation, classes, états, séquences, activité, déploiement |
| [decisions.md](decisions.md) | Décisions du maître d'ouvrage et choix techniques |
| [`database/01_schema.sql`](../../database/01_schema.sql) | Modèle de données PostgreSQL commenté (32 tables) |
| [`database/02_reference_data.sql`](../../database/02_reference_data.sql) | Permissions, rôles et modèle de rapport du cahier des charges |
| [Maquettes](https://claude.ai/artifact/P5UJG98wNWZei9K8AXnUwB) | 26 écrans mobiles et web, style validé le 23 décembre 2026 (accès sur invitation) |
| [API](../api/README.md) | Spécification OpenAPI, synchronisation et temps réel |
| [Plan de déploiement](../deploiement/README.md) | Serveurs, stockage, sauvegardes, sécurité et supervision |

## Installer et tester le schéma

PostgreSQL 18, base vide :

```bash
psql -U postgres -f database/00_roles.sql
psql -U postgres -c 'CREATE DATABASE syco OWNER syco_owner'
psql -U syco_owner -d syco -v ON_ERROR_STOP=1 -f database/01_schema.sql -f database/02_reference_data.sql
pip install 'psycopg[binary]' pytest
SYCO_DSN="host=localhost dbname=syco" pytest database/tests
```

Les tests écrivent des données : ne jamais les lancer sur une base réelle. Ils utilisent aussi le compte administrateur `postgres` pour vieillir des rapports (autre nom : variable `SYCO_ADMIN`).
