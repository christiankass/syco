# Diagrammes UML

## Cas d'utilisation : reporting

Le chef d'équipe peut aussi rédiger son propre rapport.

```mermaid
flowchart LR
  agent([Agent de terrain])
  chef([Chef d'équipe])
  resp([Responsable de service])
  coord([Coordonnateur])
  adminc([Administrateur COUSP])
  subgraph S1[Reporting]
    direction TB
    u1(Rédiger son rapport, même hors ligne)
    u2(Soumettre et corriger)
    u3(Consulter les rapports de sa portée)
    u4(Valider, retourner, rejeter)
    u5(Rouvrir un rapport avec motif)
    u6(Consulter les rapports partenaires)
  end
  agent --- u1 & u2
  chef --- u3 & u4
  resp --- u3 & u4 & u5
  coord --- u5 & u6
  adminc --- u6
```

## Cas d'utilisation : communication et administration

```mermaid
flowchart LR
  tous([Tout utilisateur])
  coord([Coordonnateur])
  adminc([Administrateur COUSP])
  adminp([Administrateur partenaire])
  subgraph S2[Communication]
    m1(Échanger en privé et en groupe)
    m2(Créer un groupe inter-organisations)
    m3(Diffuser une alerte)
  end
  subgraph S3[Administration]
    a2(Gérer organisations et accords)
    a1(Gérer comptes, rôles et équipes)
    a3(Consulter l'audit)
  end
  tous --- m1
  coord --- m2 & m3
  adminc --- m2 & m3 & a2 & a1 & a3
  adminp --- a1 & a3
```

## Classes : organisations, comptes et droits

```mermaid
classDiagram
  direction TB
  class Organization {
    kind : coordinator | partner
    code
    timezone
    settings
  }
  class Partnership {
    share_reports
    shared_from_status
    allow_messaging
    starts_on, ends_on
  }
  class OrganizationMember {
    employee_number
    job_title
    is_active
  }
  class User {
    email
    last_name, middle_name, first_name
    availability
    is_super_admin
  }
  class Department {
    type : direction | service
    manager_id
  }
  class Team {
    name
    leader_id
  }
  class UserAssignment {
    reporting_weekdays
    starts_on, ends_on
  }
  class GeographicZone {
    zone_type
    code
    name
  }
  class UserRole {
    portée : organisation, service ou équipe
  }
  class Role {
    code
    name
  }
  class Permission {
    code
  }
  Organization "1" --> "*" OrganizationMember
  User "1" --> "*" OrganizationMember
  Organization "1" --> "*" Partnership : partage encadré
  Organization "1" --> "*" Department
  Department "0..1" --> "*" Department : sous-services
  Department "1" --> "*" Team
  OrganizationMember "1" --> "*" UserAssignment
  Team "0..1" --> "*" UserAssignment
  GeographicZone "0..1" --> "*" UserAssignment
  OrganizationMember "1" --> "*" UserRole
  Role "1" --> "*" UserRole
  Role "*" --> "*" Permission
```

## Classes : rapport journalier

```mermaid
classDiagram
  direction TB
  class DailyReport {
    id créé sur le téléphone
    reference
    report_date
    status
    version
    unicité : author_id + report_date
  }
  class ReportTemplate {
    name
    version
  }
  class ReportSection {
    section_key
    title
    content : blocs JSON
    plain_text
  }
  class ReportAttachment {
    caption
    position
  }
  class MediaFile {
    kind : image | audio | document
    sha256
    received_bytes
    upload_status
    scan_status
  }
  class ReviewWorkflow {
    portée
    étapes ordonnées
  }
  class ReportReviewStep {
    cycle
    step_order
    status
    decided_by
    comments
  }
  class ReportStatusHistory {
    previous_status
    new_status
    actor_id
    comment
    created_at
  }
  class SyncOperation {
    id = clé d'idempotence
    operation
    result
    response
  }
  ReportTemplate "1" --> "*" DailyReport
  DailyReport "1" *-- "*" ReportSection
  DailyReport "1" *-- "*" ReportAttachment
  MediaFile "1" --> "*" ReportAttachment
  DailyReport "1" *-- "*" ReportReviewStep
  ReviewWorkflow ..> ReportReviewStep : génère à la soumission
  DailyReport "1" *-- "*" ReportStatusHistory
  SyncOperation ..> DailyReport : rejouable sans doublon
```

## Classes : messagerie et notifications

```mermaid
classDiagram
  direction TB
  class Conversation {
    type : direct | group
    name
    organization_id
    last_message_seq
  }
  class ConversationMember {
    role : member | admin
    organization_id
    last_delivered_seq
    last_read_seq
    left_at
  }
  class Message {
    id créé sur l'appareil
    seq
    body
    priority
    reply_to_id
  }
  class MessageAttachment {
    position
  }
  class MediaFile {
    kind
    sha256
    upload_status
  }
  class Notification {
    type
    priority
    read_at
  }
  class Device {
    platform
    push_token
    revoked_at
  }
  Conversation "1" *-- "2..*" ConversationMember
  Conversation "1" *-- "*" Message
  ConversationMember "1" --> "*" Message : envoie
  Message "0..1" --> "*" Message : réponse à
  Message "1" *-- "*" MessageAttachment
  MediaFile "1" --> "*" MessageAttachment
  ConversationMember "1" --> "*" Notification : reçoit
  Notification ..> Device : poussée vers
```

## États du rapport

Le valideur peut aussi décider directement depuis « Soumis ».

```mermaid
stateDiagram-v2
  direction TB
  state "Brouillon" as draft
  state "Soumis" as submitted
  state "En cours de validation" as in_review
  state "À corriger" as correction
  state "Validé" as validated
  state "Rejeté" as rejected
  state "Archivé" as archived
  [*] --> draft
  draft --> submitted : soumettre, pièces jointes arrivées
  submitted --> in_review : ouverture par le valideur
  in_review --> validated : dernière étape approuvée
  in_review --> correction : retour avec motif
  in_review --> rejected : rejet avec motif
  correction --> submitted : nouvelle soumission
  validated --> correction : réouverture avec motif
  rejected --> correction : réouverture avec motif
  validated --> archived
  rejected --> archived
  archived --> [*]
```

## États de synchronisation, sur le téléphone

```mermaid
stateDiagram-v2
  direction LR
  state "Local" as local
  state "En attente" as queued
  state "En cours" as syncing
  state "Synchronisé" as synced
  state "Conflit" as conflict
  [*] --> local
  local --> queued : sauvegarde
  queued --> syncing : réseau
  syncing --> queued : coupure
  syncing --> synced : accusé du serveur
  syncing --> conflict : version différente
  conflict --> queued : choix de l'agent
  synced --> local : modification
```

## Activité : circuit de validation

```mermaid
flowchart TB
  a[Agent : soumet le rapport] --> b[Serveur : choisit le circuit le plus précis<br/>équipe, puis service, puis organisation]
  b --> c{Le valideur est-il l'auteur ?}
  c -- oui --> d[Passe au responsable supérieur]
  c -- non --> e[Valideur : examine]
  d --> e
  e --> f{Décision}
  f -- approuver --> g{Autre étape ?}
  g -- oui --> e
  g -- non --> h[Validé]
  f -- retourner --> i[À corriger, motif obligatoire]
  i --> a
  f -- rejeter --> j[Rejeté, motif obligatoire]
  h -. réouverture motivée .-> i
  j -. réouverture motivée .-> i
```

## Séquence : du brouillon hors ligne à la soumission

```mermaid
sequenceDiagram
  actor A as Agent
  participant T as Téléphone
  participant S as API Laravel
  participant F as Stockage S3
  participant V as Valideur
  Note over A,T: Sans réseau
  A->>T: Rédige, photographie, enregistre
  T->>T: Base chiffrée, id et empreinte SHA-256
  A->>T: Soumet
  T->>T: File d'attente (heure du téléphone notée)
  Note over T,S: Réseau rétabli
  T->>S: PUT /reports/{id} (texte, version, clé)
  S-->>T: 200, version suivante
  loop chaque fichier
    T->>S: HEAD /uploads/{id}
    S-->>T: octets déjà reçus
    T->>S: PATCH /uploads/{id} par morceaux
    S->>S: Empreinte et antivirus
    S->>F: Dépose le fichier vérifié
    S-->>T: Fichier prêt
  end
  T->>S: POST /reports/{id}/submit
  S-->>T: Référence COUSP-RJ-2026-000042
  T-->>A: Rapport transmis
  S-)V: Notification
```

## Séquence : envoi répété et conflit

```mermaid
sequenceDiagram
  participant T as Téléphone
  participant S as API Laravel
  participant W as Web (même agent)
  Note over T,S: Réponse perdue, même envoi répété
  T->>S: PUT /reports/{id} (clé K)
  S--xT: réponse perdue
  T->>S: PUT /reports/{id} (clé K)
  S-->>T: Même réponse, rien n'est réécrit
  Note over T,W: Modifié sur deux appareils
  W->>S: PUT version 3
  S-->>W: 200, version 4
  T->>S: PUT version 3
  S-->>T: 409, contenu de la version 4
  T->>T: Garde les deux textes, l'agent choisit
  T->>S: PUT version 4
  S-->>T: 200, version 5
```

## Séquence : message instantané

```mermaid
sequenceDiagram
  participant A as Expéditeur
  participant S as API Laravel
  participant D as PostgreSQL
  participant R as Reverb
  participant B as Destinataire
  A->>S: POST /messages (id créé localement)
  S->>D: Enregistre, attribue le numéro
  D-->>S: numéro 128
  S-->>A: Envoyé (128)
  S->>R: Diffuse après validation en base
  alt connecté
    R-->>B: Signal, sans le texte
    B->>S: Messages après le numéro 127
    B->>S: Reçu jusqu'à 128
  else hors ligne
    S-)B: Notification push sans contenu
    B->>S: Messages après le numéro 125
  end
  B->>S: Lu jusqu'à 128
  S->>R: Diffuse l'accusé
  R-->>A: Lu
```

## Déploiement

```mermaid
flowchart TB
  subgraph C[Clients]
    m[Mobile React Native<br/>base locale chiffrée]
    w[Web Next.js]
  end
  n[Nginx, HTTPS]
  subgraph B[Serveur Laravel]
    api[API REST]
    rv[Reverb, WebSocket]
    q[Files d'attente<br/>antivirus, vignettes, PDF, rappels]
  end
  pg[(PostgreSQL<br/>rôles app et worker séparés)]
  rd[(Redis<br/>cache, files, présence)]
  s3[(Stockage compatible S3)]
  push[FCM et APNs]
  m & w --> n
  n --> api & rv
  api --> pg & rd & s3
  rv --> rd
  q --> pg & s3 & rd
  q --> push
  push -.-> m
```
