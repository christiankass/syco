"""Vérifie sur une vraie base les règles garanties par le schéma SYCO.
Usage : SYCO_DSN="host=localhost port=5432 dbname=syco" pytest test_schema.py
La base doit être vide, avec 00_roles, 01_schema et 02_reference_data appliqués."""
import os, uuid, threading, datetime as dt
import psycopg, pytest
from psycopg.errors import InsufficientPrivilege, UniqueViolation, RaiseException, ForeignKeyViolation, CheckViolation

DSN = os.environ["SYCO_DSN"]
U = uuid.uuid4
COUSP, PART, OTHER = U(), U(), U()
agent, chief, coord, p_agent, p_chief, o_agent = (U() for _ in range(6))
ORG = {agent: COUSP, chief: COUSP, coord: COUSP, p_agent: PART, p_chief: PART, o_agent: OTHER}
DEP = {COUSP: U(), PART: U(), OTHER: U()}
_day = [dt.date(2026, 1, 1)]


def next_day():
    _day[0] += dt.timedelta(days=1)
    return _day[0]


class As:
    """Une transaction au nom d'un utilisateur, comme le fera le serveur."""
    def __init__(self, user, cross=False):
        self.user, self.cross = user, cross
    def __enter__(self):
        self.c = psycopg.connect(DSN + " user=syco_app")
        for k, v in (("user_id", self.user), ("organization_id", ORG[self.user]), ("cross_read", "on" if self.cross else "")):
            self.c.execute("SELECT set_config(%s, %s, true)", (f"app.{k}", str(v)))
        return self.c
    def __exit__(self, t, *_):
        self.c.commit() if t is None else self.c.rollback()
        self.c.close()


def one(c, q, p=()):
    return c.execute(q, p).fetchone()[0]


@pytest.fixture(scope="session", autouse=True)
def data():
    with psycopg.connect(DSN + " user=syco_worker") as c:
        for o, k, code in ((COUSP, "coordinator", "COUSP"), (PART, "partner", "PART"), (OTHER, "partner", "AUTRE")):
            c.execute("INSERT INTO organizations(id,kind,code,name) VALUES(%s,%s,%s,%s)", (o, k, code, code))
            c.execute("INSERT INTO departments(id,organization_id,type,name) VALUES(%s,%s,'service','Terrain')", (DEP[o], o))
        for i, (u, o) in enumerate(ORG.items()):
            c.execute("INSERT INTO users(id,email,password,last_name,first_name) VALUES(%s,%s,'x','N','P')", (u, f"u{i}@example.org"))
            c.execute("INSERT INTO organization_members(organization_id,user_id) VALUES(%s,%s)", (o, u))
        c.execute("""INSERT INTO partnerships(id,coordinator_organization_id,partner_organization_id,share_reports,allow_messaging,starts_on)
                     VALUES(%s,%s,%s,true,true,'2026-01-01')""", (U(), COUSP, PART))


def report(user, day=None, rid=None):
    rid = rid or U()
    with As(user) as c:
        c.execute("""INSERT INTO daily_reports(id,organization_id,author_id,report_date,template_id,department_id,author_name,department_name)
                     VALUES(%s,%s,%s,%s,(SELECT id FROM report_templates LIMIT 1),%s,'Agent','Terrain')""",
                  (rid, ORG[user], user, day or next_day(), DEP[ORG[user]]))
    return rid


def move(user, rid, status, reason=None):
    with As(user) as c:
        n = c.execute("UPDATE daily_reports SET status=%s, status_reason=%s WHERE id=%s", (status, reason, rid)).rowcount
    return n


def media(user, ready=True):
    m = U()
    with As(user) as c:
        c.execute("""INSERT INTO media_files(id,organization_id,owner_id,kind,original_name,mime_type,byte_size,sha256)
                     VALUES(%s,%s,%s,'image','p.jpg','image/jpeg',10,repeat('a',64))""", (m, ORG[user], user))
        if ready:
            c.execute("""UPDATE media_files SET received_bytes=10,upload_status='ready',scan_status='clean',
                         storage_path='x',verified_at=now() WHERE id=%s""", (m,))
    return m


def attach(user, rid, m, owner=None):
    with As(user) as c:
        c.execute("INSERT INTO report_attachments(id,organization_id,report_id,media_file_id,media_owner_id) VALUES(%s,%s,%s,%s,%s)",
                  (U(), ORG[user], rid, m, owner or user))


def group(creator, *members):
    g = U()
    with As(creator) as c:
        c.execute("INSERT INTO conversations(id,organization_id,type,name,created_by) VALUES(%s,%s,'group','G',%s)", (g, ORG[creator], creator))
        for u in (creator, *members):
            c.execute("INSERT INTO conversation_members(conversation_id,user_id,organization_id) VALUES(%s,%s,%s)", (g, u, ORG[u]))
    return g


def send(user, g, mid=None):
    mid = mid or U()
    with As(user) as c:
        c.execute("INSERT INTO messages(id,conversation_id,seq,sender_id,body) VALUES(%s,%s,0,%s,'ok') ON CONFLICT (id) DO NOTHING", (mid, g, user))
    return mid


# ── Unicité et synchronisation
def test_un_rapport_par_agent_et_par_jour():
    d = next_day(); report(agent, d)
    with pytest.raises(UniqueViolation): report(agent, d)

def test_vingt_synchronisations_simultanees_un_seul_rapport():
    d, ok = next_day(), []
    def go():
        try: report(agent, d); ok.append(1)
        except UniqueViolation: pass
    ts = [threading.Thread(target=go) for _ in range(20)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert len(ok) == 1

def test_operation_rejouee_refusee():
    op = U()
    def go():
        with As(agent) as c:
            c.execute("INSERT INTO sync_operations(id,organization_id,user_id,device_id,operation,entity_id,payload_sha256,result) VALUES(%s,%s,%s,'d','report.save',%s,repeat('a',64),'applied')", (op, COUSP, agent, U()))
    go()
    with pytest.raises(UniqueViolation): go()

def test_conflit_de_version_detecte():
    rid = report(agent)
    with As(agent) as c:
        assert c.execute("UPDATE daily_reports SET mission_title='A' WHERE id=%s AND version=1", (rid,)).rowcount == 1
        assert c.execute("UPDATE daily_reports SET mission_title='B' WHERE id=%s AND version=1", (rid,)).rowcount == 0

def test_date_future_refusee():
    with pytest.raises(RaiseException, match="REPORT_DATE_FUTURE"): report(agent, dt.date.today() + dt.timedelta(days=3))

# ── Cycle de vie
def test_circuit_complet_reference_et_historique():
    rid = report(agent)
    move(agent, rid, "submitted"); move(chief, rid, "in_review"); move(chief, rid, "correction_requested", "Préciser le lieu")
    move(agent, rid, "submitted"); move(chief, rid, "validated")
    with As(agent) as c:
        assert one(c, "SELECT reference FROM daily_reports WHERE id=%s", (rid,)).startswith("COUSP-RJ-2026-")
        rows = c.execute("SELECT new_status, actor_id, comment FROM report_status_history WHERE report_id=%s ORDER BY id", (rid,)).fetchall()
    assert [r[0] for r in rows] == ["draft", "submitted", "in_review", "correction_requested", "submitted", "validated"]
    assert rows[3][1:] == (chief, "Préciser le lieu")

def test_transitions_interdites():
    rid = report(agent)
    with pytest.raises(RaiseException, match="REPORT_TRANSITION"): move(agent, rid, "archived")

def test_motif_obligatoire():
    rid = report(agent); move(agent, rid, "submitted")
    with pytest.raises(RaiseException, match="REASON_REQUIRED"): move(chief, rid, "rejected")

def test_pas_d_autovalidation():
    rid = report(agent); move(agent, rid, "submitted")
    with pytest.raises(RaiseException, match="SELF_REVIEW"): move(agent, rid, "validated")

def test_contenu_verrouille_apres_soumission():
    rid = report(agent); move(agent, rid, "submitted")
    with pytest.raises(RaiseException, match="REPORT_LOCKED"):
        with As(agent) as c:
            c.execute("INSERT INTO report_sections(report_id,organization_id,section_key,title,position) VALUES(%s,%s,'needs','B',1)", (rid, COUSP))
    with pytest.raises(RaiseException, match="REPORT_LOCKED"):
        with As(agent) as c: c.execute("DELETE FROM daily_reports WHERE id=%s", (rid,))

def test_brouillon_supprimable_par_son_auteur():
    rid = report(agent); attach(agent, rid, media(agent))
    with As(agent) as c: assert c.execute("DELETE FROM daily_reports WHERE id=%s", (rid,)).rowcount == 1

def test_soumission_bloquee_si_piece_jointe_incomplete():
    rid = report(agent); attach(agent, rid, media(agent, ready=False))
    with pytest.raises(RaiseException, match="MEDIA_PENDING"): move(agent, rid, "submitted")

def test_historique_non_modifiable():
    with pytest.raises(InsufficientPrivilege):
        with As(chief) as c: c.execute("UPDATE report_status_history SET comment='x'")

# ── Isolation
def test_brouillon_invisible_du_responsable():
    rid = report(agent)
    with As(chief) as c: assert one(c, "SELECT count(*) FROM daily_reports WHERE id=%s", (rid,)) == 0

def test_partenaire_ne_voit_pas_le_cousp():
    rid = report(agent); move(agent, rid, "submitted")
    with As(p_chief, cross=True) as c: assert one(c, "SELECT count(*) FROM daily_reports WHERE organization_id=%s", (COUSP,)) == 0

def test_cousp_lit_le_partenaire_sous_accord_sans_modifier():
    rid = report(p_agent)
    with As(p_agent) as c: c.execute("INSERT INTO report_sections(report_id,organization_id,section_key,title,position) VALUES(%s,%s,'needs','B',1)", (rid, PART))
    q = "SELECT count(*) FROM daily_reports WHERE id=%s"
    with As(coord, cross=True) as c: assert one(c, q, (rid,)) == 0            # brouillon
    move(p_agent, rid, "submitted")
    with As(coord) as c: assert one(c, q, (rid,)) == 0                        # sans la permission
    with As(coord, cross=True) as c:
        assert one(c, q, (rid,)) == 1
        assert one(c, "SELECT count(*) FROM report_sections WHERE report_id=%s", (rid,)) == 1
        assert c.execute("UPDATE daily_reports SET status='validated' WHERE id=%s", (rid,)).rowcount == 0

@pytest.fixture
def accord():
    """Modifie l'accord COUSP-partenaire, puis le remet en état."""
    def change(**v):
        with psycopg.connect(DSN + " user=syco_worker") as c:
            c.execute(f"UPDATE partnerships SET {', '.join(k + '=%s' for k in v)} WHERE partner_organization_id=%s", (*v.values(), PART))
    yield change
    change(share_reports=True, shared_from_status="submitted", ends_on=None, starts_on=dt.date(2026, 1, 1))

def stamp(rid, **v):
    """Vieillit un rapport : le déclencheur interdit de le faire autrement."""
    with psycopg.connect(DSN + " user=" + os.environ.get("SYCO_ADMIN", "postgres")) as c:
        c.execute("SET session_replication_role = replica")
        c.execute(f"UPDATE daily_reports SET {', '.join(k + '=%s' for k in v)} WHERE id=%s", (*v.values(), rid))

def seen(rid):
    with As(coord, cross=True) as c: return one(c, "SELECT count(*) FROM daily_reports WHERE id=%s", (rid,)) == 1

TODAY = dt.date.today()
def ago(n): return dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=n)

def test_fin_d_accord_garde_les_rapports_deja_partages(accord):
    old, late = report(p_agent), report(p_agent)
    m = media(p_agent); attach(p_agent, old, m)
    for r in (old, late): move(p_agent, r, "submitted")
    stamp(old, first_submitted_at=ago(10), submitted_at=ago(10))
    accord(ends_on=TODAY - dt.timedelta(days=5))
    assert seen(old) and not seen(late)                    # soumis après la fin : jamais partagé
    with As(coord, cross=True) as c:
        assert one(c, "SELECT count(*) FROM media_files WHERE id=%s", (m,)) == 1
        assert one(c, "SELECT count(*) FROM report_status_history WHERE report_id=%s", (old,)) == 2
        assert c.execute("UPDATE daily_reports SET mission_title='x' WHERE id=%s", (old,)).rowcount == 0
    with As(coord) as c: assert one(c, "SELECT count(*) FROM daily_reports WHERE id=%s", (old,)) == 0
    accord(ends_on=TODAY - dt.timedelta(days=11))
    assert not seen(old)

def test_correction_apres_la_fin_ne_retire_pas_l_acces(accord):
    rid = report(p_agent); move(p_agent, rid, "submitted")
    stamp(rid, first_submitted_at=ago(10), submitted_at=ago(10))
    accord(ends_on=TODAY - dt.timedelta(days=5))
    move(p_chief, rid, "correction_requested", "Préciser"); assert seen(rid)
    move(p_agent, rid, "submitted"); assert seen(rid)

def test_fin_d_accord_avec_partage_apres_validation(accord):
    kept, late, rejected = (report(p_agent) for _ in range(3))
    for r in (kept, late, rejected): move(p_agent, r, "submitted"); stamp(r, first_submitted_at=ago(10))
    for r in (kept, late): move(p_chief, r, "validated")
    move(p_chief, rejected, "rejected", "Doublon"); move(p_chief, rejected, "archived")
    stamp(kept, first_validated_at=ago(9))
    accord(shared_from_status="validated")
    assert seen(kept) and seen(late) and not seen(rejected)   # un rejet archivé n'a jamais été validé
    accord(ends_on=TODAY - dt.timedelta(days=5))
    assert seen(kept) and not seen(late) and not seen(rejected)

def test_retirer_le_partage_coupe_tout(accord):
    rid = report(p_agent); move(p_agent, rid, "submitted"); assert seen(rid)
    accord(share_reports=False)
    assert not seen(rid)

def test_date_de_partage_non_falsifiable():
    rid = report(p_agent); move(p_agent, rid, "submitted")
    with As(p_agent) as c:
        c.execute("UPDATE daily_reports SET first_submitted_at='2026-01-01', first_validated_at='2026-01-01' WHERE id=%s", (rid,))
        d, v = c.execute("SELECT first_submitted_at, first_validated_at FROM daily_reports WHERE id=%s", (rid,)).fetchone()
    assert d.date() >= TODAY - dt.timedelta(days=1) and v is None

def test_sans_accord_rien_n_est_visible():
    rid = report(o_agent); move(o_agent, rid, "submitted")
    with As(coord, cross=True) as c: assert one(c, "SELECT count(*) FROM daily_reports WHERE id=%s", (rid,)) == 0

def test_partenaire_ne_peut_pas_creer_d_accord():
    with pytest.raises(InsufficientPrivilege):
        with As(p_chief) as c:
            c.execute("INSERT INTO partnerships(id,coordinator_organization_id,partner_organization_id,share_reports,starts_on) VALUES(%s,%s,%s,true,'2026-01-01')", (U(), PART, OTHER))

def test_sans_contexte_aucune_ligne():
    with psycopg.connect(DSN + " user=syco_app") as c: assert one(c, "SELECT count(*) FROM daily_reports") == 0

def test_on_ne_joint_pas_le_fichier_d_un_autre():
    rid, m = report(agent), media(chief)
    for owner in (agent, chief):
        with pytest.raises(ForeignKeyViolation): attach(agent, rid, m, owner)

def test_fichier_lisible_seulement_via_un_rapport_visible():
    rid, m = report(agent), media(agent); attach(agent, rid, m)
    q = "SELECT count(*) FROM media_files WHERE id=%s"
    with As(chief) as c: assert one(c, q, (m,)) == 0
    move(agent, rid, "submitted")
    with As(chief) as c: assert one(c, q, (m,)) == 1
    with As(p_chief) as c: assert one(c, q, (m,)) == 0

# ── Messagerie
def test_message_reserve_aux_participants():
    g = group(coord, agent); send(agent, g)
    with As(coord) as c: assert one(c, "SELECT count(*) FROM messages WHERE conversation_id=%s", (g,)) == 1
    with As(chief) as c: assert one(c, "SELECT count(*) FROM messages WHERE conversation_id=%s", (g,)) == 0
    with pytest.raises((InsufficientPrivilege, ForeignKeyViolation)): send(chief, g)

def test_groupe_inter_organisations_selon_accord():
    g = group(coord, p_agent); send(p_agent, g)
    with pytest.raises(RaiseException, match="PARTNERSHIP_REQUIRED"): group(coord, o_agent)

def test_message_renvoye_sans_doublon_ni_trou():
    g = group(coord, agent); m = send(agent, g); send(agent, g, m); send(agent, g)
    with As(coord) as c: assert [r[0] for r in c.execute("SELECT seq FROM messages WHERE conversation_id=%s ORDER BY seq", (g,))] == [1, 2]

def test_ordre_stable_sous_charge():
    g = group(coord, agent)
    ts = [threading.Thread(target=send, args=(u, g)) for u in (coord, agent) * 15]
    [t.start() for t in ts]; [t.join() for t in ts]
    with As(coord) as c: assert [r[0] for r in c.execute("SELECT seq FROM messages WHERE conversation_id=%s ORDER BY seq", (g,))] == list(range(1, 31))

def test_participant_sorti_perd_l_acces():
    g = group(coord, agent); send(coord, g)
    with As(coord) as c: c.execute("UPDATE conversation_members SET left_at=now() WHERE conversation_id=%s AND user_id=%s", (g, agent))
    with As(agent) as c: assert one(c, "SELECT count(*) FROM messages WHERE conversation_id=%s", (g,)) == 0

def test_message_non_modifiable():
    g = group(coord, agent); send(coord, g)
    with pytest.raises(InsufficientPrivilege):
        with As(coord) as c: c.execute("UPDATE messages SET body='x'")

# ── Rapports attendus
def test_rapports_attendus_et_non_transmis():
    with psycopg.connect(DSN + " user=syco_worker") as c:
        c.execute("INSERT INTO user_assignments(organization_id,user_id,department_id,starts_on) VALUES(%s,%s,%s,'2025-06-02')", (PART, p_chief, DEP[PART]))
    report(p_chief, dt.date(2025, 6, 3)) 
    with As(p_chief) as c:
        rows = c.execute("SELECT status FROM expected_reports('2025-06-02','2025-06-08') WHERE user_id=%s ORDER BY report_date", (p_chief,)).fetchall()
    assert [r[0] for r in rows] == ["missing", "draft", "missing", "missing", "missing"]
