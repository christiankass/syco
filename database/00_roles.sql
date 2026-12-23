-- À exécuter une fois, par un superutilisateur, avant 01_schema.sql.
-- Les mots de passe se fixent au déploiement (\password), jamais dans ce fichier.
--   syco_owner   possède les tables, sert uniquement aux migrations
--   syco_app     serveur web et WebSocket ; soumis à l'isolation des organisations
--   syco_worker  tâches planifiées et connexion initiale ; ignore l'isolation, jamais exposé au web
CREATE ROLE syco_owner  LOGIN NOSUPERUSER;
CREATE ROLE syco_app    LOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE syco_worker LOGIN NOSUPERUSER BYPASSRLS;
-- Une tâche qui lit pour une personne (export) reprend les droits du site, isolation comprise
GRANT syco_app TO syco_worker;
