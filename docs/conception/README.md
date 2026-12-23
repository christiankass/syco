# Conception technique

| Document | Contenu |
|---|---|
| [diagrammes.md](diagrammes.md) | Diagrammes UML : cas d'utilisation, classes, états, séquences, activité, déploiement |
| [decisions.md](decisions.md) | Choix techniques et points à confirmer |
| [`database/01_schema.sql`](../../database/01_schema.sql) | Modèle de données PostgreSQL commenté (32 tables) |
| [`database/02_reference_data.sql`](../../database/02_reference_data.sql) | Permissions, rôles et modèle de rapport du cahier des charges |

## Installer et tester le schéma

PostgreSQL 18, base vide :

```bash
psql -U postgres -f database/00_roles.sql
psql -U postgres -c 'CREATE DATABASE syco OWNER syco_owner'
psql -U syco_owner -d syco -v ON_ERROR_STOP=1 -f database/01_schema.sql -f database/02_reference_data.sql
pip install 'psycopg[binary]' pytest
SYCO_DSN="host=localhost dbname=syco" pytest database/tests
```

Les tests écrivent des données : ne jamais les lancer sur une base réelle.
