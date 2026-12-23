# Dossier de recette

Il compare SYCO aux critères de la section 12 du cahier des charges. Chaque critère est couvert par des essais automatiques, lancés sur une base PostgreSQL 18 réelle. Les essais du téléphone passent par le vrai serveur, mais dans un téléphone simulé : **aucun vrai téléphone n'a encore été essayé.**

Date des essais : 23 décembre 2026. Rien n'est encore déployé. La recette du COUSP se fait sur le serveur de recette, avec la [fiche à signer](#fiche-à-signer).

## Critères de recette

« Vérifié » : les essais automatiques passent. « À finir » : une partie demande un vrai téléphone ou un service extérieur.

| # | Critère | État | Essais principaux |
|---|---|---|---|
| 1 | Création et gestion des organisations | Vérifié | `AdministrationTest`, `administration.spec.ts` |
| 2 | Création et gestion des comptes | Vérifié, y compris par une liste | `AdministrationTest`, `ImportTest`, `administration.spec.ts` |
| 3 | Affectation des agents aux équipes | Vérifié | `AdministrationTest::test_affectations_successives`, `ImportTest` |
| 4 | Un seul rapport par agent et par jour | Vérifié | `ReportTest::test_un_seul_rapport_par_jour_toutes_organisations_confondues` |
| 5 | Texte, images et audio dans un rapport | À finir : micro et appareil photo réels | `MediaTest`, `rapports.spec.ts`, `pieces-jointes.test.tsx` |
| 6 | Sauvegarde automatique des brouillons | Vérifié | `rapports.spec.ts`, `rapports.test.tsx` |
| 7 | Rédaction complète sans connexion | À finir : vrai téléphone | `rapports.test.tsx`, `pieces-jointes.test.tsx` |
| 8 | Synchronisation après reconnexion | À finir : l'application doit être ouverte | `rapports.test.tsx`, `messagerie.test.tsx` |
| 9 | Reprise des transferts interrompus | Vérifié | `MediaTest::test_envoi_par_morceaux_avec_reprise`, `rapports.spec.ts` |
| 10 | Aucun doublon après des envois répétés | Vérifié | `ReportTest::test_un_envoi_repete_renvoie_la_premiere_reponse`, `rapports.test.tsx` |
| 11 | Transmission et validation des rapports | Vérifié | `ReportTest`, `rapports.spec.ts` |
| 12 | Communication individuelle instantanée | Vérifié | `ConversationTest`, `messagerie.spec.ts` |
| 13 | Création et gestion des groupes | Vérifié | `ConversationTest::test_groupes`, `messagerie.spec.ts` |
| 14 | Fichiers dans les conversations | Vérifié | `ConversationTest::test_fichiers`, `messagerie.spec.ts` |
| 15 | Réception des notifications | À finir : comptes Firebase et Apple | `ReportTest`, `ConversationTest`, `notifications.spec.ts` |
| 16 | Consultation des tableaux de bord | Vérifié | `DashboardTest`, `pilotage.spec.ts` |
| 17 | Permissions entre organisations | Vérifié | `SecurityTest`, `AdministrationTest`, `ReportTest::test_rapports_des_partenaires`, `database/tests` |
| 18 | Conservation et récupération des données | À finir : sauvegarde du serveur de production et de Garage | `DashboardTest::test_effacement_et_archivage`, `database/verifier_restauration.sh` |

## Sécurité

| Contrôle | Résultat |
|---|---|
| Toutes les routes, sans connexion | Refus, sauf connexion, mot de passe oublié et adresses signées de fichiers |
| Toutes les routes réservées, pour cinq rôles qui n'ont pas la permission | Refus |
| Administrateur d'un partenaire visant les vrais identifiants du COUSP (rapports, comptes, fichiers, groupes, exports, circuits…) | Refus, et aucune donnée modifiée |
| Toutes les listes lues par un partenaire | Aucun nom, adresse ni identifiant du COUSP |
| Textes hostiles (SQL, HTML, caractère nul) et champs de droits ajoutés à une requête | Refusés ou gardés comme simple texte |
| Mots de passe et codes faux | Blocage après 5 essais |
| Mot de passe oublié | Même réponse. Durée portée de 0,2 à 0,5 seconde : l'ancienne était trop proche du temps de calcul, et pouvait révéler qu'un compte existe |
| Fichiers | Type vérifié sur le contenu, antivirus prévu, adresse chiffrée qui expire |
| Dépendances du serveur et du site | Aucune faille connue |
| Dépendances du téléphone | 35 alertes, 14 élevées, aucune critique. Les paquets en cause sont des outils de compilation et d'essai, absents du code embarqué (vérifié sur la version Android). À revoir à chaque version d'Expo |

Les trois premiers contrôles parcourent la liste des routes du serveur : une route ajoutée plus tard est contrôlée d'office.

Ces contrôles ne remplacent pas un audit par une équipe extérieure, conseillé avant l'ouverture aux partenaires.

## Restauration d'une sauvegarde

Essai fait sur une base de démonstration : 38 tables, 2 573 lignes, 505 rapports. La copie restaurée a le même contenu, ligne par ligne, et les mêmes règles de sécurité. Pour le refaire :

```bash
PGHOST=… PGUSER=postgres database/verifier_restauration.sh syco
```

Les fichiers joints ne sont pas dans la base. Leur restauration se vérifie avec Garage, sur le serveur de recette.

## Ce qui reste

À faire avant la recette du COUSP :

- essayer l'application sur de vrais téléphones Android et iOS ;
- fournir les comptes Firebase et Apple, puis essayer les notifications ;
- essayer Garage et ClamAV sur le serveur de recette. Ils fonctionnent déjà dans l'essai complet lancé par GitHub (`docker/essai/essai.sh`) : fichier sain gardé, faux virus refusé, données conservées après un redémarrage ;
- fournir la liste officielle des provinces et des zones de santé, à importer dans Paramètres ;
- faire confirmer les règles de [`decisions.md`](../conception/decisions.md).

Demandé dans le cahier des charges ou utile, mais absent de la section 12 :

- photo de profil et photo de groupe ;
- titres et listes dans l'éditeur (le texte se saisit sans mise en forme) ;
- envoi des rapports quand l'application mobile est fermée ;
- rédaction hors ligne sur le site (seule une coupure pendant la saisie est couverte) ;
- choix des permissions de chaque rôle à l'écran ;
- manuel d'utilisation et formation (phase de déploiement).

## Fiche à signer

À remplir par le COUSP sur le serveur de recette, avec deux téléphones, un ordinateur et un compte partenaire.

| # | Ce qu'on fait | Ce qu'on doit voir | Oui / Non | Remarque |
|---|---|---|---|---|
| 1 | Créer un partenaire et son accord | Son administrateur reçoit une invitation | | |
| 2 | Importer une liste de cinq agents, dont une ligne fausse | La ligne fausse est signalée, rien n'est créé ; la liste corrigée passe | | |
| 3 | Changer un agent d'équipe | Son nouveau chef voit ses rapports suivants | | |
| 4 | Commencer deux rapports le même jour | Le premier s'ouvre, aucun second n'est créé | | |
| 5 | Ajouter une photo et un son à un rapport | Ils s'ouvrent sur l'ordinateur du chef | | |
| 6 | Fermer l'application pendant la saisie | Le texte est toujours là | | |
| 7 | Mode avion : écrire tout un rapport et le soumettre | Le téléphone l'accepte et annonce l'attente | | |
| 8 | Remettre le réseau, application ouverte | Le rapport part seul | | |
| 9 | Couper le réseau pendant l'envoi d'une photo | L'envoi reprend sans repartir de zéro | | |
| 10 | Couper et remettre le réseau plusieurs fois | Un seul rapport et un seul exemplaire de chaque message | | |
| 11 | Demander une correction, corriger, valider | L'historique montre chaque étape | | |
| 12 | Échanger des messages entre deux téléphones | Ils arrivent en quelques secondes | | |
| 13 | Créer un groupe, puis retirer une personne | Elle ne le voit plus | | |
| 14 | Envoyer un document dans une conversation | L'autre personne l'ouvre | | |
| 15 | Diffuser une alerte, téléphone verrouillé | Le téléphone sonne | | |
| 16 | Ouvrir le tableau de bord | Les nombres correspondent aux rapports du jour | | |
| 17 | Se connecter comme partenaire | Rien du COUSP n'est visible | | |
| 18 | Se connecter sur un téléphone neuf | Rapports et messages reviennent | | |

Date : ………… Pour le COUSP, nom et signature : …………………… Pour l'équipe de réalisation : ……………………

Décision : ☐ acceptée ☐ acceptée avec réserves ☐ refusée
