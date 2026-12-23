# Application mobile SYCO

Expo SDK 58, Android et iOS. Déjà en place : connexion, second facteur, mot de passe oublié, profil, changement d'organisation, téléphones connectés, ouverture hors ligne, rapports journaliers rédigés et soumis hors ligne, avec photos, audio et documents, messagerie et notifications. En français et en anglais.

## Lancer

Démarrer d'abord le [serveur Laravel](../api/README.md), puis :

```bash
npm ci
cp .env.example .env.local   # adresse du serveur
npm start
```

Sur un vrai téléphone, `EXPO_PUBLIC_API_URL` est l'adresse du poste sur le réseau local, et Laravel doit écouter dessus (`php artisan serve --host 0.0.0.0`). L'adresse est figée à la compilation. Une version publiée n'accepte que HTTPS.

## Tester

```bash
npm run lint && npm run typecheck && npm test
```

`npm test` pilote les écrans contre le vrai serveur. Il lui faut PHP, PostgreSQL, Redis et une base `syco_mobile`, **effacée à chaque lancement** :

```bash
psql -U postgres -c 'CREATE DATABASE syco_mobile OWNER syco_owner'
```

## Règles pour la suite du code

- Les types de l'API sont ceux du site (`web/lib/api-types.ts`), tirés du contrat. Les importer avec `import type` seulement.
- Un appel authentifié passe par `send()` de `useSession()` : il suit l'état du réseau et ferme une session refusée.
- `DEVICE_REVOKED` efface toutes les données locales. `UNAUTHENTICATED` demande de se reconnecter, sans effacer les rapports en attente d'envoi.
- Le jeton et le profil sont dans le coffre du téléphone (`src/lib/vault.ts`), jamais ailleurs.
- Tout texte affiché est dans `src/messages/fr.ts` et `src/messages/en.ts`.
- `android/` et `ios/` sont produits par `npx expo prebuild` : les réglages natifs vont dans `app.json`, ou dans `app.config.js` s'ils dépendent du poste de compilation.

## Rapports hors ligne

- `src/lib/report-store.ts` garde les rapports en mémoire et écrit chaque changement dans une base SQLite chiffrée (`src/lib/database.ts`), dont la clé est dans le coffre.
- Une synchronisation envoie d'abord ce qui attend, puis lit les changements du serveur. La demande est enregistrée avec sa clé avant de partir : sans réponse, la même repart, donc jamais de doublon.
- Un refus qui demande un choix (conflit de version, rapport déjà soumis, second rapport du jour) bloque ce rapport seulement, jusqu'à la décision de la personne.
- L'envoi se fait tant que l'application est ouverte. L'envoi en arrière-plan reste à faire.
- Une pièce jointe attend dans le dossier privé de l'application (`src/lib/files.ts`), protégé par le chiffrement du téléphone mais pas par la clé de la base. Une sauvegarde iCloud peut la contenir jusqu'à son envoi. Elle est effacée dès que le serveur l'a vérifiée.
- Tous les textes partent avant les fichiers. Un fichier part par morceaux de 256 Ko, et reprend où le serveur s'est arrêté. Le rapport n'est soumis qu'avec tous ses fichiers.
- L'option « Wi-Fi seulement » ne retient que les fichiers, et donc la soumission des rapports qui en ont.
- `WRITE_EXTERNAL_STORAGE` reste permis : sans lui, l'appareil photo est refusé sur Android 8 et 9.
- Dans les essais, le SQLite de Node remplace celui du téléphone, sans chiffrement.

## Messagerie

- `src/lib/chat-store.ts` garde les conversations, leurs 200 derniers messages et les messages non envoyés dans la même base chiffrée. Le brouillon d'une conversation y est aussi.
- Un message part avec son identifiant comme clé d'envoi : renvoyé après une coupure, il n'est jamais enregistré deux fois. L'ordre est gardé dans chaque conversation.
- `src/lib/realtime.ts` écoute Reverb tant que l'application est ouverte. Un signal fait relire l'API. Sans temps réel, la liste se relit toutes les 15 secondes.
- Une personne retirée d'un groupe perd aussi la copie gardée sur son téléphone, à la synchronisation suivante.
- Le compilateur React est actif dans l'application mais pas dans les essais : ce qu'un écran affiche doit venir de `useChats()` ou `useReports()`, jamais d'une méthode du magasin, dont le résultat resterait figé.

## Notifications

- `src/lib/notice-store.ts` garde les 50 dernières dans la base chiffrée. Une lecture faite hors ligne part au retour du réseau.
- Une alerte critique non lue reste en tête de tous les écrans.
- Le téléphone sonne application fermée seulement si elle est compilée avec les comptes ci-dessous, et si le serveur a [les siens](../docs/deploiement/README.md#notifications-sur-les-téléphones). Sans eux, l'application fonctionne et prévient tant qu'elle est ouverte.
- Android : `GOOGLE_SERVICES_JSON=/chemin/google-services.json` pendant `npx expo prebuild`. Le fichier vient du projet Firebase, pour l'application `cd.cousp.syco`.
- iPhone : `SYCO_IOS_PUSH=1`, une fois « Push Notifications » activé pour `cd.cousp.syco` dans le compte Apple Developer.
- Toucher une alerte ouvre la conversation ou le rapport, après un changement d'organisation si besoin.
- Pas encore essayé : un vrai téléphone, et un vrai envoi par Firebase ou Apple.
