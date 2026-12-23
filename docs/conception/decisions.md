# Décisions de conception

## Arrêtées par le maître d'ouvrage

- Utilisateurs : COUSP et partenaires.
- Un rapport par agent et par jour.
- Messagerie individuelle et groupes, sans appels.
- Rédaction hors ligne et synchronisation automatique.
- Application séparée de COUSP Task Manager (23 décembre 2026).
- À la fin d'un accord, le COUSP garde l'accès aux rapports déjà partagés (23 décembre 2026).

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

## À confirmer

1. **Partage des rapports partenaires** : dès la soumission (réglage actuel) ou après validation interne. Réglable par partenaire (`partnerships.shared_from_status`).
2. **Rapport rejeté** : il peut être rouvert avec un motif. Sinon l'agent n'aurait plus de rapport possible ce jour-là.
3. **Agent dans deux organisations** : un seul rapport par jour au total.
4. **Stockage des fichiers** : MinIO, prévu au cahier des charges, n'est plus maintenu (dépôt archivé le 25 avril 2026). Le code vise l'interface S3 ; le [plan de déploiement](../deploiement/README.md) propose Garage.
5. **Synthèses pour les partenaires** : la maquette prévoit une option pour montrer les chiffres globaux aux partenaires. Elle n'existe ni dans le schéma ni dans l'API ; à ajouter si elle est retenue.

## Règles laissées à l'application

La base ne vérifie pas la portée des rôles (équipe, service), les rubriques obligatoires, ni les droits d'administration d'un groupe. Le serveur Laravel doit les contrôler et les tester.
