<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            COMMENT ON COLUMN notifications.data IS 'Lu dans l''application seulement : la notification push ne le contient jamais';

            -- Une seule notification non lue par conversation
            CREATE UNIQUE INDEX notifications_message_idx ON notifications (user_id, organization_id, entity_id) WHERE type = 'message.new' AND read_at IS NULL;

            -- L'isolation cache les notifications et le réglage de sourdine des autres membres : cette fonction ne sert qu'à l'auteur du message.
            -- Elle renvoie les personnes à alerter. Des messages ordinaires qui se suivent n'alertent qu'une fois toutes les deux minutes.
            CREATE FUNCTION app_notify_message(p_message uuid) RETURNS TABLE (id uuid, user_id uuid, organization_id uuid) LANGUAGE sql
            SECURITY DEFINER SET search_path = public, pg_temp AS $$
              INSERT INTO notifications AS n (organization_id, user_id, type, priority, entity_id, data)
              SELECT cm.organization_id, cm.user_id, 'message.new', m.priority, m.conversation_id,
                     jsonb_build_object('sender', concat_ws(' ', s.first_name, s.last_name), 'group', c.name)
              FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN users s ON s.id = m.sender_id
              JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.left_at IS NULL AND cm.user_id <> m.sender_id
              WHERE m.id = p_message AND m.sender_id = app_user_id()
                AND (m.priority IN ('urgent', 'critical') OR cm.muted_until IS NULL OR cm.muted_until <= now())
              ON CONFLICT (user_id, organization_id, entity_id) WHERE type = 'message.new' AND read_at IS NULL
              DO UPDATE SET data = EXCLUDED.data, created_at = now(),
                priority = (ARRAY['normal','important','urgent','critical'])[GREATEST(array_position(ARRAY['normal','important','urgent','critical'], n.priority::text),
                                                                                    array_position(ARRAY['normal','important','urgent','critical'], EXCLUDED.priority::text))]
              WHERE EXCLUDED.priority <> 'normal' OR n.created_at < now() - interval '2 minutes'
              RETURNING n.id, n.user_id, n.organization_id $$;

            -- Destinataires d'une diffusion, dans son organisation et celles liées par un accord de messagerie.
            -- L'isolation cache les affectations des partenaires : elles ne servent ici qu'à choisir, sans être montrées.
            CREATE FUNCTION app_alert_audience(p_organizations uuid[], p_departments uuid[], p_teams uuid[], p_zones uuid[])
            RETURNS TABLE (user_id uuid, organization_id uuid) LANGUAGE sql STABLE
            SECURITY DEFINER SET search_path = public, pg_temp AS $$
              WITH RECURSIVE zones AS (
                SELECT id FROM geographic_zones WHERE id = ANY (p_zones)
                UNION SELECT z.id FROM geographic_zones z JOIN zones ON z.parent_id = zones.id)
              SELECT DISTINCT ON (m.user_id) m.user_id, m.organization_id
              FROM organization_members m JOIN users u ON u.id = m.user_id JOIN organizations o ON o.id = m.organization_id
              WHERE m.is_active AND u.is_active AND o.is_active AND m.user_id <> app_user_id() AND m.organization_id = ANY (p_organizations)
                AND (m.organization_id = app_organization_id() OR EXISTS (
                  SELECT 1 FROM partnerships p WHERE p.coordinator_organization_id = app_organization_id() AND p.partner_organization_id = m.organization_id
                    AND p.allow_messaging AND p.starts_on <= current_date AND (p.ends_on IS NULL OR p.ends_on >= current_date)))
                AND (cardinality(p_departments || p_teams || p_zones) = 0 OR EXISTS (
                  SELECT 1 FROM user_assignments a WHERE a.organization_id = m.organization_id AND a.user_id = m.user_id
                    AND a.starts_on <= current_date AND (a.ends_on IS NULL OR a.ends_on >= current_date)
                    AND (cardinality(p_departments || p_teams) = 0 OR a.department_id = ANY (p_departments) OR a.team_id = ANY (p_teams))
                    AND (cardinality(p_zones) = 0 OR a.zone_id IN (SELECT id FROM zones))))
              ORDER BY m.user_id, (m.organization_id = app_organization_id()) DESC, m.organization_id $$;

            REVOKE EXECUTE ON FUNCTION app_notify_message(uuid), app_alert_audience(uuid[], uuid[], uuid[], uuid[]) FROM PUBLIC;
            GRANT  EXECUTE ON FUNCTION app_notify_message(uuid), app_alert_audience(uuid[], uuid[], uuid[], uuid[]) TO syco_app, syco_worker;

            -- Après une réinstallation, le même jeton peut arriver d'un nouvel appareil : l'ancien ne le garde pas
            CREATE FUNCTION devices_move_push_token() RETURNS trigger LANGUAGE plpgsql
            SECURITY DEFINER SET search_path = public, pg_temp AS $$
            BEGIN
              IF NEW.push_token IS NOT NULL THEN
                UPDATE devices SET push_token = NULL WHERE push_token = NEW.push_token AND id <> NEW.id;
              END IF;
              RETURN NEW;
            END $$;
            CREATE TRIGGER devices_move_push_token BEFORE INSERT OR UPDATE OF push_token ON devices FOR EACH ROW EXECUTE FUNCTION devices_move_push_token();
            SQL);
    }

    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TRIGGER devices_move_push_token ON devices;
            DROP FUNCTION devices_move_push_token();
            DROP FUNCTION app_alert_audience(uuid[], uuid[], uuid[], uuid[]);
            DROP FUNCTION app_notify_message(uuid);
            DROP INDEX notifications_message_idx;
            SQL);
    }
};
