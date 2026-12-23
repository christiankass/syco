# Décisions de conception

## Arrêtées par le maître d'ouvrage

- Utilisateurs : COUSP et partenaires.
- Un rapport par agent et par jour.
- Messagerie individuelle et groupes, sans appels.
- Rédaction hors ligne et synchronisation automatique.
- Application séparée de COUSP Task Manager (23 décembre 2026).
- À la fin d'un accord, le COUSP garde l'accès aux rapports déjà partagés (23 décembre 2026).

Confirmées le 23 décembre 2026 :

- Le COUSP voit les rapports partenaires dès leur soumission. Réglable par partenaire (`partnerships.shared_from_status`).
- Un rapport rejeté peut être rouvert avec un motif. Sinon l'agent n'aurait plus de rapport possible ce jour-là.
- Un agent membre de deux organisations fait un seul rapport par jour au total.
- Les fichiers sont stockés avec Garage, par l'interface S3. MinIO, prévu au cahier des charges, n'est plus maintenu (dépôt archivé le 25 avril 2026).
- Les partenaires ne voient pas les synthèses globales. L'option de la maquette est retirée.

## Choix techniques

| Choix | Raison |
|---|---|
| Identifiants des rapports, fichiers et messages créés sur l'appareil (UUID) | Un envoi répété retombe sur la même ligne |
| Contrainte `UNIQUE (author_id, report_date)` | Le doublon est impossible, même avec des envois simultanés |
| Version du rapport vérifiée à chaque écriture | Une modification sur deux appareils est détectée, jamais écrasée |
| Soumission refusée tant qu'une pièce jointe n'est pas arrivée | Le valideur ne voit que des rapports complets |
| Isolation par Row Level Security, avec un rôle applicatif qui ne possède pas les tables | Une erreur dans le code ne suffit pas à exposer une autre organisation |
| Accord explicite et daté entre le COUSP et chaque partenaire | Rien n'est partagé par défaut |
| Accusés par numéro de dernier message reçu et lu | Une ligne par participant au lieu d'une ligne par message et par personne |
| Statuts de synchronisation gardés sur le téléphone | Ils décrivent l'appareil, pas le rapport |
| Notifications push sans contenu sanitaire | Elles passent par les serveurs de Google et d'Apple |
| PostgreSQL 18, Laravel 13 | Versions maintenues : novembre 2030 et mars 2028 |

## Fin d'un accord partenaire

- Un rapport reste lisible par le COUSP s'il a été partagé au plus tard le jour de fin de l'accord : à sa première soumission, ou à sa première validation si l'accord partage après validation.
- Un rapport rédigé pendant l'accord mais soumis après sa fin n'est pas partagé.
- Un rapport gardé reste lisible s'il est corrigé ensuite, et le COUSP voit la version corrigée.
- Pour couper aussi l'accès aux anciens rapports, retirer le partage de l'accord (`share_reports`).

## Comptes et droits

Choix faits pendant le développement :

- Un compte est unique par adresse e-mail. Il peut appartenir à plusieurs organisations, et chacune ne gère que son rattachement : fonction, matricule, rôles, suspension.
- Seul le COUSP peut rattacher un compte existant à une autre organisation, ou modifier l'identité d'une personne présente dans plusieurs.
- Les administrateurs et les coordonnateurs doivent activer le second facteur avant d'accéder aux données.
- On ne peut pas attribuer un rôle dont les droits d'administration dépassent les siens, ni modifier son propre compte. Les droits de terrain (rédiger, valider) ne comptent pas : un administrateur crée des agents sans pouvoir lui-même rédiger.
- Le COUSP peut créer un compte chez un partenaire, par exemple son premier administrateur. Il ne modifie pas les comptes suivants.

## Rapports et validation

Choix faits pendant le développement, à confirmer avec le COUSP :

- Sans circuit configuré, une seule étape : le chef d'équipe, sinon le responsable du service (ou de la direction), sinon tout responsable de service. Avec un circuit, le plus précis l'emporte : équipe, service, organisation.
- Une étape sans personne pour la traiter est passée. La même personne ne valide pas deux fois.
- Quand le valideur désigné se déclare indisponible ou est suspendu, toute personne qui peut valider dans cette équipe ou ce service le remplace.
- Un agent sans affectation ne peut pas créer de rapport. Le service et l'équipe sont ceux de la date du rapport, et ne changent plus après la première soumission.
- Le titre de la mission est obligatoire à la soumission, comme les rubriques marquées obligatoires.
- Publier un nouveau modèle ne change que les rapports de l'organisation. Les partenaires gardent le modèle commun.

## Pièces jointes

- Types acceptés : JPEG, PNG, WebP ; M4A, AAC, MP3, OGG, WAV ; PDF, Word, Excel, OpenDocument, texte et CSV. Les anciens formats `.doc` et `.xls`, qui peuvent contenir des macros sans que l'extension le montre, sont refusés.
- Sur mobile, une photo est réduite à 2 048 pixels et perd sa position GPS. Ajoutée depuis le site, elle est gardée telle quelle. À confirmer avec le COUSP.
- Un fichier envoyé mais joint à aucun rapport ni message est effacé après 7 jours.

## Messagerie

À confirmer avec le COUSP :

- Une personne ajoutée à un groupe lit aussi les anciens messages.
- Un groupe réunit 200 personnes au plus. Son créateur en est l'administrateur ; si le dernier administrateur part, le plus ancien membre le devient.
- Tout agent peut écrire à un collègue, ou à un partenaire dont l'accord permet la messagerie. Créer un groupe, y réunir plusieurs organisations, et envoyer un message urgent ou critique demandent chacun une permission.
- À la fin d'un accord, une conversation privée reste lisible sans nouveau message. Dans un groupe, le partenaire ne peut plus écrire aussitôt, puis en est retiré dans l'heure.
- Un message envoyé ne se modifie pas et ne s'efface pas.
- L'expéditeur voit combien de personnes ont lu son message.

## Notifications

À confirmer avec le COUSP :

- L'agent dont le rapport manque est prévenu à l'heure de rappel de son organisation, une fois par jour. Une personne indisponible ne l'est pas. À l'heure limite, le chef d'équipe apprend combien de rapports manquent.
- Une conversation n'a qu'une notification non lue à la fois, et ne fait sonner le téléphone que toutes les 2 minutes au plus. Un message important, urgent ou critique sonne toujours.
- Une conversation en sourdine ne prévient que pour un message urgent ou critique.
- Une instruction ou une alerte demande la permission `alerts.publish`. Elle vise des organisations, réduites si besoin à des services, des équipes et des zones. Seul un partenaire dont l'accord permet la messagerie peut être visé.
- Une alerte critique reste en tête de l'écran jusqu'à sa lecture.
- L'écran verrouillé ne montre que le type et le niveau, par exemple « Message urgent ».
- Une notification est effacée après 90 jours. Le message, le rapport et la trace de l'alerte dans le journal d'audit restent.

## Tableaux de bord et exports

À confirmer avec le COUSP :

- Un rapport est attendu de chaque agent affecté et actif, les jours prévus par son affectation. Un brouillon compte comme non transmis. Les jours fériés et les congés ne sont pas pris en compte.
- Le taux de transmission compare les rapports attendus et ceux qui sont arrivés. Un rapport écrit un jour non attendu compte dans les transmis, jamais dans ce taux.
- Un filtre par zone suit l'affectation de l'agent pour les attendus, et la zone du rapport pour les autres nombres.
- Le délai de validation est le délai médian entre la dernière soumission et la validation.
- La coordination voit les nombres de chaque partenaire dont l'accord permet le partage, sans le détail de ses services ni de ses équipes.
- Exporter demande la permission `reports.export`, que les chefs d'équipe, les agents et les observateurs n'ont pas. Chaque demande est inscrite au journal d'audit. Le fichier est effacé après 24 heures.
- Un PDF de liste compte 1 000 lignes au plus, un fichier Excel 20 000. Le texte des rubriques n'est que dans Excel et dans le PDF d'un seul rapport.
- Un rapport validé ou rejeté passe aux archives après le délai choisi par son organisation, compté depuis sa dernière modification. Sans délai choisi, rien n'est archivé. Un rapport archivé ne se rouvre plus.

## Import et conservation

À confirmer avec le COUSP :

- Une liste d'utilisateurs s'importe en entier ou pas du tout. Elle ne donne que les rôles agent de terrain, chef d'équipe, responsable de service et observateur. Les rôles d'administration se donnent un par un.
- L'affectation importée commence le jour même, avec un rapport attendu du lundi au vendredi.
- La liste des provinces et des zones de santé est commune à toutes les organisations. Seul un administrateur du COUSP la modifie. Un import ajoute ou renomme, sans jamais retirer.
- Une organisation peut fixer une durée de conservation en années. Chaque nuit, ses rapports validés, rejetés ou archivés plus anciens sont effacés définitivement ; leurs fichiers suivent. Le journal d'audit garde le nombre de rapports effacés. Sans durée choisie, rien n'est effacé. Les sauvegardes gardent une copie jusqu'à 12 mois de plus.

## Règles laissées à l'application

La base ne vérifie pas la portée des rôles (équipe, service), les rubriques obligatoires, ni les droits d'administration d'un groupe. Le serveur Laravel doit les contrôler et les tester.
