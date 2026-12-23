-- Rôles communs, permissions et modèle de rapport du cahier des charges (rôle syco_owner)
BEGIN;
INSERT INTO permissions (code, description) VALUES
 ('reports.write','Rédiger et soumettre son rapport journalier'),
 ('reports.view','Consulter les rapports de sa portée (équipe, service ou organisation)'),
 ('reports.validate','Valider, retourner ou rejeter les rapports de sa portée'),
 ('reports.reopen','Rouvrir un rapport validé ou rejeté, avec motif'),
 ('reports.view_partners','Consulter les rapports partagés par les partenaires'),
 ('reports.export','Exporter rapports et statistiques (PDF, Excel)'),
 ('dashboard.view','Consulter le tableau de bord de sa portée'),
 ('alerts.publish','Diffuser une instruction ou une alerte opérationnelle'),
 ('conversations.create_group','Créer un groupe dans son organisation'),
 ('conversations.create_cross_group','Créer un groupe entre organisations'),
 ('messages.send_urgent','Envoyer un message urgent ou critique'),
 ('users.manage','Gérer les comptes de son organisation'),
 ('roles.assign','Attribuer les rôles dans son organisation'),
 ('structures.manage','Gérer directions, services, équipes et affectations'),
 ('workflows.manage','Configurer les circuits de validation'),
 ('templates.manage','Configurer les modèles de rapport'),
 ('organizations.manage','Créer et désactiver les organisations'),
 ('partnerships.manage','Gérer les accords de partage avec les partenaires'),
 ('audit.view','Consulter le journal d''audit');

INSERT INTO roles (code, name) VALUES
 ('cousp_admin','Administrateur COUSP'), ('coordinator','Coordonnateur'),
 ('partner_admin','Administrateur partenaire'), ('service_manager','Responsable de service'),
 ('team_leader','Chef d''équipe'), ('field_agent','Agent de terrain'), ('observer','Observateur');
-- Le super administrateur est un attribut du compte (users.is_super_admin), hors organisation.

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM (VALUES
 ('cousp_admin','reports.view reports.view_partners reports.export dashboard.view alerts.publish conversations.create_group conversations.create_cross_group messages.send_urgent users.manage roles.assign structures.manage workflows.manage templates.manage organizations.manage partnerships.manage audit.view'),
 ('coordinator','reports.view reports.view_partners reports.reopen reports.export dashboard.view alerts.publish conversations.create_group conversations.create_cross_group messages.send_urgent'),
 ('partner_admin','reports.view reports.export dashboard.view conversations.create_group users.manage roles.assign structures.manage workflows.manage audit.view'),
 ('service_manager','reports.view reports.validate reports.reopen reports.export dashboard.view conversations.create_group messages.send_urgent'),
 ('team_leader','reports.write reports.view reports.validate dashboard.view conversations.create_group messages.send_urgent'),
 ('field_agent','reports.write'),
 ('observer','reports.view dashboard.view')) AS m(role_code, codes)
JOIN roles r ON r.code = m.role_code AND r.organization_id IS NULL
CROSS JOIN LATERAL unnest(string_to_array(m.codes, ' ')) AS p(code);

WITH t AS (INSERT INTO report_templates (id, name) VALUES (uuidv7(), 'Rapport journalier') RETURNING id)
INSERT INTO report_template_sections (template_id, section_key, label_fr, label_en, position, is_required)
SELECT t.id, s.* FROM t, (VALUES
 ('objective','Objectif de la mission','Mission objective',1,true),
 ('activities','Activités réalisées','Activities carried out',2,true),
 ('details','Description détaillée des interventions','Detailed description of interventions',3,false),
 ('results','Résultats obtenus','Results achieved',4,true),
 ('difficulties','Difficultés rencontrées','Difficulties encountered',5,false),
 ('incidents','Incidents ou événements constatés','Incidents or events observed',6,false),
 ('needs','Besoins identifiés','Needs identified',7,false),
 ('recommendations','Recommandations','Recommendations',8,false),
 ('observations','Observations complémentaires','Additional observations',9,false)
) AS s(section_key, label_fr, label_en, position, is_required);
COMMIT;
