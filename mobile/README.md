# Application mobile SYCO

Expo SDK 58, Android et iOS. Déjà en place : connexion, second facteur, mot de passe oublié, profil, changement d'organisation, téléphones connectés, ouverture hors ligne, rapports journaliers rédigés et soumis hors ligne. En français et en anglais.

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
- `android/` et `ios/` sont produits par `npx expo prebuild` : les réglages natifs vont dans `app.json`.

## Rapports hors ligne

- `src/lib/report-store.ts` garde les rapports en mémoire et écrit chaque changement dans une base SQLite chiffrée (`src/lib/database.ts`), dont la clé est dans le coffre.
- Une synchronisation envoie d'abord ce qui attend, puis lit les changements du serveur. La demande est enregistrée avec sa clé avant de partir : sans réponse, la même repart, donc jamais de doublon.
- Un refus qui demande un choix (conflit de version, rapport déjà soumis, second rapport du jour) bloque ce rapport seulement, jusqu'à la décision de la personne.
- L'envoi se fait tant que l'application est ouverte. L'envoi en arrière-plan reste à faire.
- Dans les essais, le SQLite de Node remplace celui du téléphone, sans chiffrement.
