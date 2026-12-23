-- SYCO : schéma PostgreSQL 18
-- Reporting journalier, synchronisation hors ligne et messagerie du COUSP et de ses partenaires.
-- À exécuter avec le rôle syco_owner, après 00_roles.sql.
--
-- Paramètres posés par le serveur au début de chaque transaction (SET LOCAL), jamais par le client :
--   app.user_id          utilisateur connecté
--   app.organization_id  organisation active du jeton de connexion
--   app.cross_read       'on' seulement après contrôle de la permission reports.view_partners
BEGIN;

CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app_organization_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.organization_id', true), '')::uuid $$;
CREATE FUNCTION app_is_system() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT session_user IN ('syco_worker', 'syco_owner') $$;

-- ───────────── 1. Organisations et structures ─────────────
CREATE TABLE organizations (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  kind             varchar(15)  NOT NULL DEFAULT 'partner' CHECK (kind IN ('coordinator','partner')),
  code             varchar(20)  NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]+$'),   -- sert aux références
  name             varchar(200) NOT NULL,
  timezone         varchar(60)  NOT NULL DEFAULT 'Africa/Kinshasa',
  default_language char(2)      NOT NULL DEFAULT 'fr' CHECK (default_language IN ('fr','en')),
  is_active        boolean      NOT NULL DEFAULT true,
  settings         jsonb        NOT NULL DEFAULT '{}',   -- heure des rappels, délais, conservation
  created_at       timestamptz  NOT NULL DEFAULT now()
);
-- Un seul coordinateur : le COUSP
CREATE UNIQUE INDEX organizations_single_coordinator ON organizations (kind) WHERE kind = 'coordinator';

CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  email               varchar(190) NOT NULL,
  password            varchar(255) NOT NULL,             -- haché
  last_name           varchar(80)  NOT NULL,
  middle_name         varchar(80),                       -- postnom
  first_name          varchar(80)  NOT NULL,
  phone               varchar(30),
  avatar_path         text,
  language            char(2)      NOT NULL DEFAULT 'fr' CHECK (language IN ('fr','en')),
  is_super_admin      boolean      NOT NULL DEFAULT false,
  is_active           boolean      NOT NULL DEFAULT true,
  availability        varchar(20)  NOT NULL DEFAULT 'available' CHECK (availability IN ('available','unavailable')),
  two_factor_secret   text,                              -- chiffré par l'application
  two_factor_confirmed_at timestamptz,
  last_seen_at        timestamptz,                       -- la présence en ligne vit dans Redis
  created_at          timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE organization_members (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id         uuid NOT NULL REFERENCES users(id),
  employee_number varchar(50),
  job_title       varchar(150),
  is_active       boolean     NOT NULL DEFAULT true,
  joined_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id),
  UNIQUE (organization_id, employee_number)
);
CREATE INDEX organization_members_user_idx ON organization_members (user_id);

CREATE TABLE departments (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  parent_id       uuid,
  type            varchar(15)  NOT NULL CHECK (type IN ('direction','service')),
  name            varchar(200) NOT NULL,
  manager_id      uuid,
  is_active       boolean      NOT NULL DEFAULT true,
  UNIQUE (organization_id, id),
  UNIQUE NULLS NOT DISTINCT (organization_id, parent_id, name),
  FOREIGN KEY (organization_id, parent_id)  REFERENCES departments (organization_id, id),
  FOREIGN KEY (organization_id, manager_id) REFERENCES organization_members (organization_id, user_id)
);
CREATE INDEX departments_manager_idx ON departments (organization_id, manager_id);

CREATE TABLE teams (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id uuid NOT NULL,
  department_id   uuid NOT NULL,
  name            varchar(200) NOT NULL,
  leader_id       uuid,
  is_active       boolean NOT NULL DEFAULT true,
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, department_id, id),
  UNIQUE (department_id, name),
  FOREIGN KEY (organization_id, department_id) REFERENCES departments (organization_id, id),
  FOREIGN KEY (organization_id, leader_id)     REFERENCES organization_members (organization_id, user_id)
);
CREATE INDEX teams_leader_idx ON teams (organization_id, leader_id);

CREATE TABLE geographic_zones (
  id         uuid PRIMARY KEY,
  parent_id  uuid REFERENCES geographic_zones(id),
  zone_type  varchar(20)  NOT NULL CHECK (zone_type IN ('province','health_zone','health_area','locality')),
  code       varchar(40)  NOT NULL UNIQUE,
  name       varchar(150) NOT NULL,
  is_active  boolean      NOT NULL DEFAULT true,
  CHECK ((zone_type = 'province') = (parent_id IS NULL))
);
CREATE INDEX geographic_zones_parent_idx ON geographic_zones (parent_id);

-- Accord entre l'organisation coordinatrice (COUSP) et un partenaire : rien n'est partagé sans accord actif
CREATE TABLE partnerships (
  id                         uuid PRIMARY KEY,
  coordinator_organization_id uuid NOT NULL REFERENCES organizations(id),
  partner_organization_id     uuid NOT NULL REFERENCES organizations(id),
  share_reports              boolean NOT NULL DEFAULT false,
  shared_from_status         varchar(20) NOT NULL DEFAULT 'submitted'
                             CHECK (shared_from_status IN ('submitted','validated')),
  allow_messaging            boolean NOT NULL DEFAULT false,
  starts_on                  date NOT NULL,
  ends_on                    date,
  approved_by                uuid REFERENCES users(id),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  CHECK (coordinator_organization_id <> partner_organization_id),
  CHECK (ends_on IS NULL OR ends_on >= starts_on),
  UNIQUE (coordinator_organization_id, partner_organization_id)
);
CREATE INDEX partnerships_partner_idx  ON partnerships (partner_organization_id);
CREATE INDEX partnerships_approver_idx ON partnerships (approved_by);

-- Affectations : où travaille l'agent, et quels jours un rapport est attendu
CREATE TABLE user_assignments (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id    uuid NOT NULL,
  user_id            uuid NOT NULL,
  department_id      uuid NOT NULL,
  team_id            uuid,
  zone_id            uuid REFERENCES geographic_zones(id),
  reporting_weekdays smallint[] NOT NULL DEFAULT '{1,2,3,4,5}',   -- ISO, 1 = lundi ; vide = aucun rapport attendu
  starts_on          date NOT NULL,
  ends_on            date,
  FOREIGN KEY (organization_id, user_id)       REFERENCES organization_members (organization_id, user_id),
  FOREIGN KEY (organization_id, department_id) REFERENCES departments (organization_id, id),
  FOREIGN KEY (organization_id, department_id, team_id) REFERENCES teams (organization_id, department_id, id),
  CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CHECK (reporting_weekdays <@ '{1,2,3,4,5,6,7}'::smallint[])
);
CREATE INDEX user_assignments_user_idx ON user_assignments (organization_id, user_id, starts_on);
CREATE INDEX user_assignments_team_idx ON user_assignments (organization_id, department_id, team_id);
CREATE INDEX user_assignments_zone_idx ON user_assignments (zone_id);

-- ───────────── 2. Rôles et permissions (RBAC) ─────────────
CREATE TABLE permissions (
  code        varchar(60) PRIMARY KEY,                   -- ex. reports.validate
  description varchar(255) NOT NULL
);
CREATE TABLE roles (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id uuid REFERENCES organizations(id),     -- NULL : rôle commun
  code            varchar(50)  NOT NULL,
  name            varchar(100) NOT NULL,
  UNIQUE NULLS NOT DISTINCT (organization_id, code)
);
CREATE TABLE role_permissions (
  role_id         uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_code varchar(60) NOT NULL REFERENCES permissions(code),
  PRIMARY KEY (role_id, permission_code)
);
CREATE INDEX role_permissions_permission_idx ON role_permissions (permission_code);
-- Portée : toute l'organisation, une direction ou un service (et ses sous-services), ou une équipe
CREATE TABLE user_roles (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id uuid NOT NULL,
  user_id         uuid NOT NULL,
  role_id         uuid NOT NULL REFERENCES roles(id),
  department_id   uuid,
  team_id         uuid,
  UNIQUE NULLS NOT DISTINCT (organization_id, user_id, role_id, department_id, team_id),
  CHECK (department_id IS NULL OR team_id IS NULL),
  FOREIGN KEY (organization_id, user_id)       REFERENCES organization_members (organization_id, user_id),
  FOREIGN KEY (organization_id, department_id) REFERENCES departments (organization_id, id),
  FOREIGN KEY (organization_id, team_id)       REFERENCES teams (organization_id, id)
);
CREATE INDEX user_roles_role_idx       ON user_roles (role_id);
CREATE INDEX user_roles_department_idx ON user_roles (organization_id, department_id);
CREATE INDEX user_roles_team_idx       ON user_roles (organization_id, team_id);

-- ───────────── 3. Modèles de rapport ─────────────
CREATE TABLE report_templates (
  id             uuid PRIMARY KEY,
  organization_id uuid REFERENCES organizations(id),      -- NULL : modèle commun
  name           varchar(150) NOT NULL,
  version        integer NOT NULL DEFAULT 1,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (organization_id, name, version)
);
CREATE TABLE report_template_sections (
  template_id uuid NOT NULL REFERENCES report_templates(id) ON DELETE CASCADE,
  section_key varchar(50)  NOT NULL,
  label_fr    varchar(150) NOT NULL,
  label_en    varchar(150) NOT NULL,
  position    smallint     NOT NULL,
  is_required boolean      NOT NULL DEFAULT false,
  PRIMARY KEY (template_id, section_key),
  UNIQUE (template_id, position)
);

-- ───────────── 4. Rapports journaliers ─────────────
CREATE TABLE daily_reports (
  id                   uuid PRIMARY KEY,                 -- créé sur le téléphone
  organization_id       uuid NOT NULL,
  author_id            uuid NOT NULL,
  report_date          date NOT NULL,                    -- date métier, fuseau de l'organisation
  reference            varchar(40),                      -- attribuée à la première soumission
  template_id          uuid NOT NULL REFERENCES report_templates(id),
  department_id        uuid NOT NULL,
  team_id              uuid,
  zone_id              uuid REFERENCES geographic_zones(id),
  location_name        varchar(255),
  mission_title        varchar(255) NOT NULL DEFAULT '',
  author_name          varchar(250) NOT NULL,            -- identité figée pour l'archive et le PDF
  department_name      varchar(200) NOT NULL,
  team_name            varchar(200),
  status               varchar(25) NOT NULL DEFAULT 'draft' CHECK (status IN
                       ('draft','submitted','in_review','correction_requested','validated','rejected','archived')),
  status_reason        text,                             -- motif de la dernière transition
  version              integer NOT NULL DEFAULT 1,       -- verrou optimiste
  client_submitted_at  timestamptz,                      -- heure du téléphone, indicative
  submitted_at         timestamptz,                      -- heure du serveur, fait foi
  validated_at         timestamptz,
  first_submitted_at   timestamptz,                      -- jamais modifiées ensuite : elles disent si le rapport
  first_validated_at   timestamptz,                      -- était partagé avant la fin d'un accord (section 11)
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT one_report_per_agent_per_day UNIQUE (author_id, report_date),
  UNIQUE (organization_id, reference),
  UNIQUE (organization_id, id),
  UNIQUE (id, author_id),
  FOREIGN KEY (organization_id, author_id) REFERENCES organization_members (organization_id, user_id),
  FOREIGN KEY (organization_id, department_id) REFERENCES departments (organization_id, id),
  FOREIGN KEY (organization_id, department_id, team_id) REFERENCES teams (organization_id, department_id, id),
  CHECK (status = 'draft' OR (reference IS NOT NULL AND submitted_at IS NOT NULL))
);
CREATE INDEX daily_reports_date_idx     ON daily_reports (organization_id, report_date DESC, status);
CREATE INDEX daily_reports_unit_idx     ON daily_reports (organization_id, department_id, team_id, report_date DESC);
CREATE INDEX daily_reports_author_idx   ON daily_reports (organization_id, author_id);
CREATE INDEX daily_reports_zone_idx     ON daily_reports (zone_id, report_date DESC);
CREATE INDEX daily_reports_template_idx ON daily_reports (template_id);
CREATE INDEX daily_reports_recent_idx   ON daily_reports (report_date DESC, id DESC);   -- vue consolidée du COUSP
CREATE INDEX daily_reports_pending_idx  ON daily_reports (organization_id, submitted_at)
  WHERE status IN ('submitted','in_review');

CREATE TABLE report_reference_counters (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  year            smallint NOT NULL,
  last_value      integer  NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, year)
);

CREATE TABLE report_sections (
  report_id      uuid NOT NULL,
  organization_id uuid NOT NULL,
  section_key    varchar(50)  NOT NULL,
  title          varchar(150) NOT NULL,
  position       smallint     NOT NULL,
  content        jsonb NOT NULL DEFAULT '{"type":"doc","content":[]}',  -- blocs de l'éditeur
  plain_text     text  NOT NULL DEFAULT '',                             -- recherche, PDF, Excel
  PRIMARY KEY (report_id, section_key),
  FOREIGN KEY (organization_id, report_id) REFERENCES daily_reports (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX report_sections_fk_idx     ON report_sections (organization_id, report_id);
CREATE INDEX report_sections_search_idx ON report_sections USING gin (to_tsvector('french', plain_text));

-- ───────────── 5. Fichiers (rapports et messages) ─────────────
CREATE TABLE media_files (
  id                uuid PRIMARY KEY,                    -- créé sur le téléphone
  organization_id    uuid NOT NULL,
  owner_id          uuid NOT NULL,
  kind              varchar(10)  NOT NULL CHECK (kind IN ('image','audio','document')),
  original_name     varchar(255) NOT NULL,
  mime_type         varchar(100) NOT NULL,
  byte_size         bigint NOT NULL CHECK (byte_size > 0),
  received_bytes    bigint NOT NULL DEFAULT 0,           -- position de reprise
  sha256            char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  duration_ms       integer,
  upload_status     varchar(20) NOT NULL DEFAULT 'pending'
                    CHECK (upload_status IN ('pending','uploading','verifying','ready','rejected')),
  scan_status       varchar(20) NOT NULL DEFAULT 'pending'
                    CHECK (scan_status IN ('pending','clean','infected','skipped')),
  storage_path      text,
  thumbnail_path    text,
  captured_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  verified_at       timestamptz,
  UNIQUE (id, owner_id),
  FOREIGN KEY (organization_id, owner_id) REFERENCES organization_members (organization_id, user_id),
  CHECK (received_bytes BETWEEN 0 AND byte_size),
  CHECK (upload_status <> 'ready' OR (received_bytes = byte_size AND storage_path IS NOT NULL
         AND verified_at IS NOT NULL AND scan_status IN ('clean','skipped')))
);
CREATE INDEX media_files_owner_idx      ON media_files (organization_id, owner_id);
CREATE INDEX media_files_incomplete_idx ON media_files (created_at) WHERE upload_status <> 'ready';

-- media_owner_id dans les deux clés : on ne peut joindre que ses propres fichiers à son propre rapport
CREATE TABLE report_attachments (
  id             uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  report_id      uuid NOT NULL,
  section_key    varchar(50),
  media_file_id  uuid NOT NULL,
  media_owner_id uuid NOT NULL,
  caption        varchar(500),
  position       smallint NOT NULL DEFAULT 0,
  UNIQUE (report_id, media_file_id),
  FOREIGN KEY (organization_id, report_id)     REFERENCES daily_reports (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (report_id, media_owner_id)     REFERENCES daily_reports (id, author_id)      ON DELETE CASCADE,
  FOREIGN KEY (media_file_id, media_owner_id) REFERENCES media_files (id, owner_id)
);
CREATE INDEX report_attachments_report_idx ON report_attachments (organization_id, report_id);
CREATE INDEX report_attachments_media_idx  ON report_attachments (media_file_id, media_owner_id);

-- ───────────── 6. Validation ─────────────
-- Circuit configurable par organisation ; la plus précise des portées l'emporte (équipe, service, organisation)
CREATE TABLE review_workflows (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  department_id   uuid,
  team_id         uuid,
  name            varchar(150) NOT NULL,
  is_active       boolean NOT NULL DEFAULT true,
  CHECK (department_id IS NULL OR team_id IS NULL),
  FOREIGN KEY (organization_id, department_id) REFERENCES departments (organization_id, id),
  FOREIGN KEY (organization_id, team_id)       REFERENCES teams (organization_id, id)
);
CREATE UNIQUE INDEX review_workflows_scope_unique ON review_workflows
  (organization_id, department_id, team_id) NULLS NOT DISTINCT WHERE is_active;
CREATE INDEX review_workflows_team_idx ON review_workflows (organization_id, team_id);
CREATE TABLE review_workflow_steps (
  workflow_id   uuid NOT NULL REFERENCES review_workflows(id) ON DELETE CASCADE,
  step_order    smallint NOT NULL,
  approver_type varchar(20) NOT NULL CHECK (approver_type IN ('team_leader','department_manager','role','user')),
  role_id       uuid REFERENCES roles(id),
  user_id       uuid REFERENCES users(id),
  PRIMARY KEY (workflow_id, step_order),
  CHECK ((approver_type = 'role') = (role_id IS NOT NULL)),
  CHECK ((approver_type = 'user') = (user_id IS NOT NULL))
);
CREATE INDEX review_workflow_steps_role_idx ON review_workflow_steps (role_id);
CREATE INDEX review_workflow_steps_user_idx ON review_workflow_steps (user_id);

-- Étapes concrètes d'un rapport, créées à chaque soumission
CREATE TABLE report_review_steps (
  id               uuid PRIMARY KEY,
  organization_id   uuid NOT NULL,
  report_id        uuid NOT NULL,
  cycle            smallint NOT NULL DEFAULT 1,          -- +1 à chaque nouvelle soumission
  step_order       smallint NOT NULL,
  approver_id      uuid REFERENCES users(id),
  approver_role_id uuid REFERENCES roles(id),
  status           varchar(20) NOT NULL DEFAULT 'waiting'
                   CHECK (status IN ('waiting','pending','approved','returned','rejected','skipped')),
  decided_by       uuid REFERENCES users(id),
  decided_at       timestamptz,
  comments         text,
  UNIQUE (report_id, cycle, step_order),
  FOREIGN KEY (organization_id, report_id) REFERENCES daily_reports (organization_id, id) ON DELETE CASCADE,
  CHECK (approver_id IS NOT NULL OR approver_role_id IS NOT NULL),
  CHECK (status NOT IN ('approved','returned','rejected') OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status NOT IN ('returned','rejected') OR btrim(COALESCE(comments,'')) <> '')
);
CREATE INDEX report_review_steps_report_idx ON report_review_steps (organization_id, report_id);
CREATE INDEX report_review_steps_todo_idx   ON report_review_steps (approver_id, organization_id) WHERE status = 'pending';
CREATE INDEX report_review_steps_role_idx   ON report_review_steps (approver_role_id);
CREATE INDEX report_review_steps_decider_idx ON report_review_steps (decided_by);

CREATE TABLE report_status_history (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id  uuid NOT NULL,
  report_id       uuid NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
  actor_id        uuid REFERENCES users(id),             -- NULL : traitement système
  previous_status varchar(25),
  new_status      varchar(25) NOT NULL,
  comment         text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX report_status_history_report_idx ON report_status_history (report_id, id);
CREATE INDEX report_status_history_actor_idx  ON report_status_history (actor_id);

-- ───────────── 7. Synchronisation ─────────────
CREATE TABLE sync_operations (
  id                uuid PRIMARY KEY,                    -- clé d'idempotence créée sur le téléphone
  organization_id    uuid NOT NULL,
  user_id           uuid NOT NULL,
  device_id         varchar(100) NOT NULL,
  operation         varchar(40) NOT NULL CHECK (operation IN
                    ('report.save','report.submit','report.delete_draft','media.complete','message.send')),
  entity_id         uuid NOT NULL,
  payload_sha256    char(64) NOT NULL,                   -- même clé, autre contenu : refus
  result            varchar(20) NOT NULL CHECK (result IN ('applied','conflict','rejected')),
  response          jsonb NOT NULL DEFAULT '{}',         -- renvoyée à l'identique en cas de répétition
  client_created_at timestamptz,
  processed_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, user_id) REFERENCES organization_members (organization_id, user_id)
);
CREATE INDEX sync_operations_user_idx  ON sync_operations (organization_id, user_id, processed_at DESC);
CREATE INDEX sync_operations_purge_idx ON sync_operations USING brin (processed_at);

-- ───────────── 8. Messagerie ─────────────
CREATE TABLE conversations (
  id               uuid PRIMARY KEY,
  organization_id   uuid NOT NULL REFERENCES organizations(id),   -- organisation responsable
  type             varchar(10) NOT NULL CHECK (type IN ('direct','group')),
  name             varchar(150),
  avatar_path      text,
  direct_key       varchar(73) UNIQUE,                          -- deux UUID triés
  created_by       uuid NOT NULL REFERENCES users(id),
  last_message_seq bigint NOT NULL DEFAULT 0,
  last_message_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((type = 'direct') = (direct_key IS NOT NULL)),
  CHECK ((type = 'group')  = (name IS NOT NULL))
);
CREATE INDEX conversations_organization_idx ON conversations (organization_id);
CREATE INDEX conversations_creator_idx     ON conversations (created_by);

CREATE TABLE conversation_members (
  conversation_id    uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id            uuid NOT NULL,
  organization_id     uuid NOT NULL,                      -- au titre de quelle organisation
  role               varchar(10) NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  joined_at          timestamptz NOT NULL DEFAULT now(),
  left_at            timestamptz,
  last_delivered_seq bigint NOT NULL DEFAULT 0,          -- accusé de réception
  last_read_seq      bigint NOT NULL DEFAULT 0,          -- accusé de lecture
  muted_until        timestamptz,
  PRIMARY KEY (conversation_id, user_id),
  FOREIGN KEY (organization_id, user_id) REFERENCES organization_members (organization_id, user_id),
  CHECK (last_read_seq <= last_delivered_seq)
);
CREATE INDEX conversation_members_user_idx ON conversation_members (user_id, organization_id) WHERE left_at IS NULL;
CREATE INDEX conversation_members_fk_idx   ON conversation_members (organization_id, user_id);

CREATE TABLE messages (
  id              uuid PRIMARY KEY,                      -- créé sur l'appareil : renvoi sans doublon
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  seq             bigint NOT NULL,                       -- ordre dans la conversation, donné par le serveur
  sender_id       uuid NOT NULL,
  body            text NOT NULL DEFAULT '',
  priority        varchar(10) NOT NULL DEFAULT 'normal'
                  CHECK (priority IN ('normal','important','urgent','critical')),
  reply_to_id     uuid,
  client_sent_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, seq),
  UNIQUE (conversation_id, id),
  UNIQUE (id, sender_id),
  FOREIGN KEY (conversation_id, sender_id)   REFERENCES conversation_members (conversation_id, user_id),
  FOREIGN KEY (conversation_id, reply_to_id) REFERENCES messages (conversation_id, id)
);
CREATE INDEX messages_sender_idx ON messages (conversation_id, sender_id);
CREATE INDEX messages_reply_idx  ON messages (conversation_id, reply_to_id) WHERE reply_to_id IS NOT NULL;
CREATE INDEX messages_search_idx ON messages USING gin (to_tsvector('french', body));

CREATE TABLE message_attachments (
  message_id    uuid NOT NULL,
  media_file_id uuid NOT NULL,
  sender_id     uuid NOT NULL,
  position      smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (message_id, media_file_id),
  FOREIGN KEY (message_id, sender_id)    REFERENCES messages (id, sender_id) ON DELETE CASCADE,
  FOREIGN KEY (media_file_id, sender_id) REFERENCES media_files (id, owner_id)
);
CREATE INDEX message_attachments_message_idx ON message_attachments (message_id, sender_id);
CREATE INDEX message_attachments_media_idx   ON message_attachments (media_file_id, sender_id);

-- ───────────── 9. Notifications, connexions et audit ─────────────
CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id uuid NOT NULL,
  user_id         uuid NOT NULL,
  type            varchar(40) NOT NULL CHECK (type IN
                  ('message.new','report.submitted','report.validated','report.returned','report.rejected',
                   'report.reminder','instruction.new','alert.operational')),
  priority        varchar(10) NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','important','urgent','critical')),
  entity_id       uuid,
  data            jsonb NOT NULL DEFAULT '{}',           -- jamais de contenu sanitaire : il transite par FCM et APNs
  read_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, user_id) REFERENCES organization_members (organization_id, user_id)
);
CREATE INDEX notifications_user_idx   ON notifications (organization_id, user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

CREATE TABLE devices (
  id           varchar(100) PRIMARY KEY,                 -- identifiant d'installation
  user_id      uuid NOT NULL REFERENCES users(id),
  platform     varchar(10) NOT NULL CHECK (platform IN ('android','ios','web')),
  push_token   text UNIQUE,
  app_version  varchar(20),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz                               -- téléphone perdu : l'application efface sa base locale
);
CREATE INDEX devices_user_idx ON devices (user_id);

CREATE TABLE login_history (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         uuid REFERENCES users(id),
  email           varchar(190) NOT NULL,
  succeeded       boolean NOT NULL,
  failure_reason  varchar(50),
  ip_address      inet,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_history_user_idx  ON login_history (user_id, created_at DESC);
CREATE INDEX login_history_email_idx ON login_history (lower(email), created_at DESC);

CREATE TABLE audit_logs (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid REFERENCES organizations(id),
  user_id         uuid REFERENCES users(id),
  action          varchar(100) NOT NULL,                 -- ex. report.exported, partner_report.viewed
  entity_type     varchar(60),
  entity_id       uuid,
  old_values      jsonb,
  new_values      jsonb,
  ip_address      inet,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_org_idx    ON audit_logs (organization_id, created_at DESC);
CREATE INDEX audit_logs_user_idx   ON audit_logs (user_id);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);

-- ───────────── 10. Règles métier garanties par la base ─────────────
CREATE FUNCTION daily_reports_guard() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'REPORT_LOCKED: un rapport déjà soumis ne peut pas être supprimé' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'REPORT_TRANSITION: un rapport commence en brouillon' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.report_date > (SELECT (now() AT TIME ZONE timezone)::date FROM organizations WHERE id = NEW.organization_id) THEN
      RAISE EXCEPTION 'REPORT_DATE_FUTURE: date postérieure au jour courant de l''organisation' USING ERRCODE = 'P0001';
    END IF;
    NEW.first_submitted_at := NULL;
    NEW.first_validated_at := NULL;
    RETURN NEW;
  END IF;
  NEW.first_submitted_at := OLD.first_submitted_at;        -- posées ici seulement, jamais par l'appelant
  NEW.first_validated_at := OLD.first_validated_at;

  IF (NEW.author_id, NEW.organization_id, NEW.id) IS DISTINCT FROM (OLD.author_id, OLD.organization_id, OLD.id)
     OR (OLD.reference IS NOT NULL AND NEW.reference IS DISTINCT FROM OLD.reference)
     OR (OLD.status <> 'draft' AND NEW.report_date <> OLD.report_date) THEN
    RAISE EXCEPTION 'REPORT_IMMUTABLE: auteur, organisation, référence et date sont figés' USING ERRCODE = 'P0001';
  END IF;

  IF OLD.status NOT IN ('draft','correction_requested')
     AND (NEW.mission_title, NEW.zone_id, NEW.location_name, NEW.department_id, NEW.team_id, NEW.template_id)
         IS DISTINCT FROM
         (OLD.mission_title, OLD.zone_id, OLD.location_name, OLD.department_id, OLD.team_id, OLD.template_id) THEN
    RAISE EXCEPTION 'REPORT_LOCKED: contenu non modifiable au statut %', OLD.status USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status <> OLD.status THEN
    IF NOT (OLD.status || '>' || NEW.status = ANY (ARRAY[
        'draft>submitted', 'correction_requested>submitted',
        'submitted>in_review', 'submitted>validated', 'submitted>correction_requested', 'submitted>rejected',
        'in_review>validated', 'in_review>correction_requested', 'in_review>rejected',
        'validated>correction_requested', 'rejected>correction_requested',
        'validated>archived', 'rejected>archived'])) THEN
      RAISE EXCEPTION 'REPORT_TRANSITION: % vers % interdit', OLD.status, NEW.status USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status IN ('correction_requested','rejected') AND btrim(COALESCE(NEW.status_reason,'')) = '' THEN
      RAISE EXCEPTION 'REPORT_REASON_REQUIRED: motif obligatoire' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status IN ('in_review','validated','rejected','correction_requested')
       AND NOT app_is_system() AND app_user_id() IS NOT DISTINCT FROM OLD.author_id THEN
      RAISE EXCEPTION 'REPORT_SELF_REVIEW: un agent ne traite pas son propre rapport' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status = 'submitted' THEN
      IF NOT app_is_system() AND app_user_id() IS DISTINCT FROM OLD.author_id THEN
        RAISE EXCEPTION 'REPORT_AUTHOR_ONLY: seul l''auteur soumet son rapport' USING ERRCODE = 'P0001';
      END IF;
      IF EXISTS (SELECT 1 FROM report_attachments a JOIN media_files m ON m.id = a.media_file_id
                 WHERE a.report_id = NEW.id AND m.upload_status <> 'ready') THEN
        RAISE EXCEPTION 'REPORT_MEDIA_PENDING: des pièces jointes ne sont pas arrivées' USING ERRCODE = 'P0001';
      END IF;
      NEW.submitted_at := now();
      NEW.first_submitted_at := COALESCE(OLD.first_submitted_at, now());
      IF NEW.reference IS NULL THEN
        INSERT INTO report_reference_counters AS c (organization_id, year, last_value)
        VALUES (NEW.organization_id, EXTRACT(year FROM NEW.report_date), 1)
        ON CONFLICT (organization_id, year) DO UPDATE SET last_value = c.last_value + 1
        RETURNING last_value INTO n;
        SELECT code || '-RJ-' || EXTRACT(year FROM NEW.report_date) || '-' || lpad(n::text, 6, '0')
          INTO NEW.reference FROM organizations WHERE id = NEW.organization_id;
      END IF;
    END IF;
    IF NEW.status = 'validated' THEN
      NEW.validated_at := now();
      NEW.first_validated_at := COALESCE(OLD.first_validated_at, now());
    END IF;
    IF NEW.status = 'correction_requested' THEN NEW.validated_at := NULL; END IF;
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER daily_reports_guard BEFORE INSERT OR UPDATE OR DELETE ON daily_reports
  FOR EACH ROW EXECUTE FUNCTION daily_reports_guard();

CREATE FUNCTION daily_reports_log() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO report_status_history (organization_id, report_id, actor_id, previous_status, new_status, comment)
  VALUES (NEW.organization_id, NEW.id, app_user_id(),
          CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
          CASE WHEN TG_OP = 'UPDATE' THEN NEW.status_reason END);
  RETURN NULL;
END $$;
CREATE TRIGGER daily_reports_log_insert AFTER INSERT ON daily_reports
  FOR EACH ROW EXECUTE FUNCTION daily_reports_log();
CREATE TRIGGER daily_reports_log_status AFTER UPDATE ON daily_reports
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION daily_reports_log();

CREATE FUNCTION report_content_guard() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE rid uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.report_id ELSE NEW.report_id END;
        r record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.report_id <> OLD.report_id THEN
    RAISE EXCEPTION 'REPORT_IMMUTABLE: un contenu ne change pas de rapport' USING ERRCODE = 'P0001';
  END IF;
  -- FOR SHARE : une soumission simultanée attend la fin de l'écriture, et inversement
  SELECT status, author_id INTO r FROM daily_reports WHERE id = rid FOR SHARE;
  IF FOUND AND r.status NOT IN ('draft','correction_requested') THEN
    RAISE EXCEPTION 'REPORT_LOCKED: contenu non modifiable au statut %', r.status USING ERRCODE = 'P0001';
  END IF;
  IF FOUND AND NOT app_is_system() AND r.author_id IS DISTINCT FROM app_user_id() THEN
    RAISE EXCEPTION 'REPORT_AUTHOR_ONLY: seul l''auteur modifie le contenu' USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER report_sections_guard BEFORE INSERT OR UPDATE OR DELETE ON report_sections
  FOR EACH ROW EXECUTE FUNCTION report_content_guard();
CREATE TRIGGER report_attachments_guard BEFORE INSERT OR UPDATE OR DELETE ON report_attachments
  FOR EACH ROW EXECUTE FUNCTION report_content_guard();

CREATE FUNCTION report_review_steps_guard() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.decided_by IS NOT NULL AND EXISTS
     (SELECT 1 FROM daily_reports WHERE id = NEW.report_id AND author_id = NEW.decided_by) THEN
    RAISE EXCEPTION 'REPORT_SELF_REVIEW: un agent ne traite pas son propre rapport' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('approved','returned','rejected') THEN
    RAISE EXCEPTION 'REVIEW_FINAL: décision déjà prise' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER report_review_steps_guard BEFORE INSERT OR UPDATE ON report_review_steps
  FOR EACH ROW EXECUTE FUNCTION report_review_steps_guard();

CREATE FUNCTION report_history_append_only() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- Seule exception : la suppression en cascade d'un brouillon
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM daily_reports WHERE id = OLD.report_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'HISTORY_APPEND_ONLY: historique en ajout seul' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER report_status_history_append_only BEFORE UPDATE OR DELETE ON report_status_history
  FOR EACH ROW EXECUTE FUNCTION report_history_append_only();

CREATE FUNCTION conversation_members_guard() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c record;
BEGIN
  SELECT organization_id, type INTO c FROM conversations WHERE id = NEW.conversation_id;
  IF NEW.organization_id <> c.organization_id AND NOT EXISTS (
    SELECT 1 FROM partnerships p
    WHERE p.allow_messaging AND p.starts_on <= current_date AND (p.ends_on IS NULL OR p.ends_on >= current_date)
      AND ((p.coordinator_organization_id = c.organization_id AND p.partner_organization_id = NEW.organization_id)
        OR (p.partner_organization_id = c.organization_id AND p.coordinator_organization_id = NEW.organization_id))) THEN
    RAISE EXCEPTION 'PARTNERSHIP_REQUIRED: aucun accord de messagerie entre ces organizations' USING ERRCODE = 'P0001';
  END IF;
  IF c.type = 'direct' AND position(NEW.user_id::text IN
       (SELECT direct_key FROM conversations WHERE id = NEW.conversation_id)) = 0 THEN
    RAISE EXCEPTION 'DIRECT_TWO_MEMBERS: une conversation privée réunit deux personnes' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER conversation_members_guard BEFORE INSERT ON conversation_members
  FOR EACH ROW EXECUTE FUNCTION conversation_members_guard();

CREATE FUNCTION messages_assign_seq() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE known bigint;
BEGIN
  PERFORM 1 FROM conversations WHERE id = NEW.conversation_id FOR UPDATE;
  SELECT seq INTO known FROM messages WHERE id = NEW.id;   -- renvoi du même message : pas de nouveau numéro
  IF FOUND THEN NEW.seq := known; RETURN NEW; END IF;
  UPDATE conversations SET last_message_seq = last_message_seq + 1, last_message_at = now()
    WHERE id = NEW.conversation_id RETURNING last_message_seq INTO NEW.seq;
  RETURN NEW;
END $$;
CREATE TRIGGER messages_assign_seq BEFORE INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION messages_assign_seq();

-- ───────────── 11. Isolation (Row Level Security) et droits ─────────────
-- Exécutée avec les droits du propriétaire, elle lit les participations sans récursion de politique.
CREATE FUNCTION app_my_conversation_ids() RETURNS SETOF uuid LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT conversation_id FROM conversation_members
  WHERE user_id = app_user_id() AND organization_id = app_organization_id() AND left_at IS NULL $$;

GRANT USAGE ON SCHEMA public TO syco_app, syco_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO syco_app, syco_worker;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO syco_app, syco_worker;
-- Journaux en ajout seul, messages non modifiables, compteurs et historique réservés aux déclencheurs
REVOKE UPDATE, DELETE ON audit_logs, login_history, sync_operations, messages, message_attachments FROM syco_app;
REVOKE UPDATE, DELETE ON audit_logs, login_history, messages FROM syco_worker;
REVOKE INSERT, UPDATE, DELETE ON report_status_history, report_reference_counters FROM syco_app, syco_worker;
REVOKE UPDATE, DELETE ON conversations FROM syco_app;
GRANT  UPDATE (name, avatar_path) ON conversations TO syco_app;
REVOKE UPDATE, DELETE ON conversation_members FROM syco_app;
GRANT  UPDATE (role, left_at, joined_at, last_delivered_seq, last_read_seq, muted_until) ON conversation_members TO syco_app;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['organization_members','departments','teams','partnerships','user_assignments','roles',
    'role_permissions','user_roles','report_templates','report_template_sections','daily_reports',
    'report_reference_counters','report_sections','media_files','report_attachments','review_workflows',
    'review_workflow_steps','report_review_steps','report_status_history','sync_operations','conversations',
    'conversation_members','messages','message_attachments','notifications','devices','audit_logs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['organization_members','departments','teams','user_assignments','user_roles','daily_reports',
    'report_sections','report_attachments','review_workflows','report_review_steps','report_status_history',
    'report_reference_counters','audit_logs'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (organization_id = app_organization_id())
                    WITH CHECK (organization_id = app_organization_id())', t);
  END LOOP;
  -- Référentiels : les lignes communes (organization_id NULL) sont lisibles par tous, modifiables par personne ici
  FOREACH t IN ARRAY ARRAY['roles','report_templates'] LOOP
    EXECUTE format('CREATE POLICY shared_read ON %I FOR SELECT USING
      (organization_id IS NULL OR organization_id = app_organization_id())', t);
    EXECUTE format('CREATE POLICY own_write ON %I USING (organization_id = app_organization_id())
      WITH CHECK (organization_id = app_organization_id())', t);
  END LOOP;
END $$;

CREATE POLICY parent_read  ON role_permissions FOR SELECT USING (role_id IN (SELECT id FROM roles));
CREATE POLICY parent_write ON role_permissions
  USING      (role_id IN (SELECT id FROM roles WHERE organization_id = app_organization_id()))
  WITH CHECK (role_id IN (SELECT id FROM roles WHERE organization_id = app_organization_id()));
CREATE POLICY parent_read  ON report_template_sections FOR SELECT USING (template_id IN (SELECT id FROM report_templates));
CREATE POLICY parent_write ON report_template_sections
  USING      (template_id IN (SELECT id FROM report_templates WHERE organization_id = app_organization_id()))
  WITH CHECK (template_id IN (SELECT id FROM report_templates WHERE organization_id = app_organization_id()));
CREATE POLICY parent_access ON review_workflow_steps
  USING      (workflow_id IN (SELECT id FROM review_workflows))
  WITH CHECK (workflow_id IN (SELECT id FROM review_workflows));

-- Accords : lisibles des deux parties, modifiables par le seul coordinateur
CREATE POLICY partnership_read  ON partnerships FOR SELECT USING
  (app_organization_id() IN (coordinator_organization_id, partner_organization_id));
CREATE POLICY partnership_write ON partnerships
  USING      (coordinator_organization_id = app_organization_id())
  WITH CHECK (coordinator_organization_id = app_organization_id() AND EXISTS
    (SELECT 1 FROM organizations o WHERE o.id = app_organization_id() AND o.kind = 'coordinator'));

-- Annuaire : ses propres appartenances, et les membres des organisations liées par un accord de messagerie
CREATE POLICY own_memberships ON organization_members FOR SELECT USING (user_id = app_user_id());
CREATE POLICY partner_directory ON organization_members FOR SELECT USING (is_active AND EXISTS (
  SELECT 1 FROM partnerships p WHERE p.allow_messaging
    AND p.starts_on <= current_date AND (p.ends_on IS NULL OR p.ends_on >= current_date)
    AND organization_members.organization_id IN (p.coordinator_organization_id, p.partner_organization_id)));

-- Lecture transversale du COUSP : lecture seule, jamais les brouillons.
-- À la fin de l'accord, les rapports déjà partagés restent lisibles ; les suivants ne le sont pas.
-- Retirer share_reports coupe tout, y compris les anciens.
CREATE POLICY coordination_read ON daily_reports FOR SELECT USING (
  current_setting('app.cross_read', true) = 'on' AND status <> 'draft' AND EXISTS (
    SELECT 1 FROM partnerships p
    WHERE p.coordinator_organization_id = app_organization_id()
      AND p.partner_organization_id = daily_reports.organization_id
      AND p.share_reports AND daily_reports.report_date >= p.starts_on
      AND p.starts_on <= current_date
      AND (p.shared_from_status = 'submitted'
           OR (daily_reports.status IN ('validated','archived') AND daily_reports.validated_at IS NOT NULL))
      AND (p.ends_on IS NULL OR p.ends_on >= current_date
           OR p.ends_on >= (CASE p.shared_from_status WHEN 'submitted' THEN daily_reports.first_submitted_at
                                                      ELSE daily_reports.first_validated_at END)::date)));
CREATE POLICY coordination_read ON user_assignments FOR SELECT USING (
  current_setting('app.cross_read', true) = 'on' AND organization_id IN (
    SELECT p.partner_organization_id FROM partnerships p
    WHERE p.coordinator_organization_id = app_organization_id() AND p.share_reports
      AND p.starts_on <= current_date AND (p.ends_on IS NULL OR p.ends_on >= current_date)));

-- Un brouillon n'est lisible que par son auteur, même dans son organisation
CREATE POLICY draft_is_private ON daily_reports AS RESTRICTIVE FOR SELECT USING
  (status <> 'draft' OR author_id = app_user_id());

-- Le contenu suit la visibilité du rapport
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['report_sections','report_attachments','report_review_steps','report_status_history'] LOOP
    EXECUTE format('CREATE POLICY coordination_read ON %I FOR SELECT USING
      (current_setting(''app.cross_read'', true) = ''on'' AND report_id IN (SELECT id FROM daily_reports))', t);
    EXECUTE format('CREATE POLICY follows_report ON %I AS RESTRICTIVE FOR SELECT USING
      (report_id IN (SELECT id FROM daily_reports))', t);
  END LOOP;
END $$;

CREATE POLICY own_operations ON sync_operations
  USING ((user_id = app_user_id() AND organization_id = app_organization_id()))
  WITH CHECK ((user_id = app_user_id() AND organization_id = app_organization_id()));

CREATE POLICY conversation_access ON conversations
  USING (created_by = app_user_id() OR id IN (SELECT app_my_conversation_ids()))
  WITH CHECK (id IN (SELECT app_my_conversation_ids())
              OR (created_by = app_user_id() AND organization_id = app_organization_id()));
CREATE POLICY member_access ON conversation_members
  USING (conversation_id IN (SELECT app_my_conversation_ids()))
  WITH CHECK (conversation_id IN (SELECT id FROM conversations));
CREATE POLICY message_read ON messages FOR SELECT
  USING (conversation_id IN (SELECT app_my_conversation_ids()));
CREATE POLICY message_send ON messages FOR INSERT
  WITH CHECK ((sender_id = app_user_id() AND conversation_id IN (SELECT app_my_conversation_ids())));
CREATE POLICY message_attachment_read ON message_attachments FOR SELECT
  USING (message_id IN (SELECT id FROM messages));
CREATE POLICY message_attachment_send ON message_attachments FOR INSERT
  WITH CHECK (sender_id = app_user_id());

-- Un fichier est lisible par son propriétaire, ou à travers un rapport ou un message visible
CREATE POLICY media_owner ON media_files
  USING ((owner_id = app_user_id() AND organization_id = app_organization_id()))
  WITH CHECK ((owner_id = app_user_id() AND organization_id = app_organization_id()));
CREATE POLICY media_read ON media_files FOR SELECT USING (
  id IN (SELECT media_file_id FROM report_attachments) OR id IN (SELECT media_file_id FROM message_attachments));

CREATE POLICY own_notifications ON notifications
  USING (user_id = app_user_id() AND organization_id = app_organization_id())
  WITH CHECK (organization_id = app_organization_id()
              OR organization_id IN (SELECT partner_organization_id FROM partnerships)
              OR organization_id IN (SELECT coordinator_organization_id FROM partnerships));
CREATE POLICY own_devices ON devices USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());

-- ───────────── 12. Rapports attendus et non transmis ─────────────
-- Un brouillon d'autrui reste invisible : il compte comme non transmis
CREATE FUNCTION expected_reports(p_from date, p_to date)
RETURNS TABLE (organization_id uuid, user_id uuid, report_date date, status varchar) LANGUAGE sql STABLE AS $$
  SELECT e.organization_id, e.user_id, e.d, COALESCE(r.status, 'missing')
  FROM (SELECT DISTINCT a.organization_id, a.user_id, g.d::date AS d
        FROM user_assignments a
        CROSS JOIN LATERAL generate_series(GREATEST(a.starts_on, p_from),
                                           LEAST(COALESCE(a.ends_on, p_to), p_to), interval '1 day') AS g(d)
        WHERE EXTRACT(isodow FROM g.d)::smallint = ANY (a.reporting_weekdays)) e
  LEFT JOIN daily_reports r ON r.author_id = e.user_id AND r.report_date = e.d $$;

COMMIT;
