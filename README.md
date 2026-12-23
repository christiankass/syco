# SYCO

Système de Coordination Opérationnelle : plateforme web et mobile de reporting journalier et de messagerie du COUSP (Centre des opérations d'urgences de santé publique) et de ses partenaires.

| Dossier | Contenu |
|---|---|
| [`docs/`](docs/conception/README.md) | Conception, API et plan de déploiement |
| [`database/`](database/01_schema.sql) | Schéma PostgreSQL 18 et ses tests |
| [`api/`](api/README.md) | Serveur Laravel |
| [`web/`](web/README.md) | Site web Next.js |
| [`mobile/`](mobile/README.md) | Application Android et iOS (Expo) |

| Étape | État |
|---|---|
| Conception | Terminée le 23 décembre 2026 |
| Connexion, organisations et comptes : serveur | Développé |
| Connexion, organisations et comptes : site web | Développé |
| Connexion : application mobile | Développé |
| Rapports et validation : serveur et site web | Développé |
| Rapports hors ligne : application mobile | Développé |
| Pièces jointes et messagerie : serveur, site web, application mobile | Développé |
| Notifications : serveur, site web, application mobile | Développé ; l'envoi vers les téléphones attend les comptes Firebase et Apple |
| Tableaux de bord, statistiques, archives, exports PDF et Excel (serveur et site) | Développé |
| Tests fonctionnels et de sécurité, import d'utilisateurs et de zones | Fait ; voir le [dossier de recette](docs/recette/README.md) |
