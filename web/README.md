# Site web SYCO

Next.js 16. Déjà en place : connexion, second facteur, profil, organisations et accords, utilisateurs (dont l'import d'une liste), zones de santé, directions et équipes, réglages, journal d'audit, rapports journaliers (recherche, rédaction, pièces jointes, validation), messagerie, notifications et diffusion d'alertes. En français et en anglais.

## Lancer

Démarrer d'abord le [serveur Laravel](../api/README.md) sur le port 8000 et Reverb sur le port 8080, puis :

```bash
npm ci
npm run dev        # http://localhost:3000
```

S'ils sont ailleurs, copier `.env.example` vers `.env.local`. `API_ORIGIN` et `REVERB_ORIGIN` sont lues à la compilation. En production, Nginx envoie directement `/api` et `/sanctum` à Laravel, et `/app` à Reverb.

## Tester

```bash
npm run lint && npm run typecheck
API_ORIGIN=http://127.0.0.1:8100 REVERB_ORIGIN=http://127.0.0.1:8180 npm run build
npm run e2e
```

`npm run e2e` pilote un navigateur contre le vrai serveur. Il lui faut PostgreSQL, Redis et une base `syco_e2e`, **effacée à chaque lancement** :

```bash
psql -U postgres -c 'CREATE DATABASE syco_e2e OWNER syco_owner'
```

## Règles pour la suite du code

- Les types de l'API viennent du contrat : après un changement de `docs/api/openapi.yaml`, lancer `npm run types`.
- Une lecture passe par SWR, une écriture par `call(api.…)` dans le `onSave` d'un `Form`. Le formulaire affiche seul les erreurs du serveur.
- Masquer un bouton ne protège rien : c'est le serveur qui contrôle les droits.
- Aucun attribut `style` : la politique de sécurité du contenu (`proxy.ts`) le bloque. Utiliser les classes Tailwind et les couleurs de `globals.css`.
- Tout texte affiché est dans `messages/fr.ts` et `messages/en.ts`.
- Une écriture de rapport porte `syncHeaders()`, et l'éditeur envoie ses enregistrements un par un : deux envois simultanés se feraient conflit.
- L'éditeur saisit du texte simple. Un gras ou une liste venus d'une autre application s'affichent, mais deviennent du texte simple si l'on corrige le rapport ici.
- Un envoi de fichier (`lib/uploads.ts`) vit hors de React : il continue quand on change de page. Un rechargement l'arrête, et rajouter le même fichier le reprend.
- Le temps réel (`lib/realtime.tsx`) ne transporte que des signaux. La liste des conversations (`lib/chat.ts`) fait foi : elle se relit au signal, ou toutes les 15 secondes sans temps réel, et la conversation ouverte la suit.
- Une notification se relit au signal `notifications.updated`. Ouvrir une conversation ou un rapport la marque lue ; une instruction ou une alerte se lit sur place.
- Les filtres d'une page vivent dans son adresse (`lib/filters.ts`). Le tableau de bord se relit toutes les minutes.
- Un graphique est un SVG sans attribut `style`, avec ses nombres dans un tableau (`components/chart.tsx`).
- Un export se demande avec `ExportButtons`, qui attend le fichier puis le télécharge.
- Un message écrit part hors de React, dans l'ordre, et repart avec le même identifiant après une coupure.
- L'API donne l'adresse complète d'un fichier. Le site n'en garde que le chemin, pour rester sur sa propre origine.
