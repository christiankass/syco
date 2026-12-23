"""Vérifie que l'API et la base de données disent la même chose.
Usage : pip install pytest pyyaml && pytest docs/api/test_contrat.py"""
import re
from pathlib import Path
import pytest, yaml

ROOT = Path(__file__).resolve().parents[2]
API = yaml.safe_load((ROOT / "docs/api/openapi.yaml").read_text())
SQL = (ROOT / "database/01_schema.sql").read_text()
REF = (ROOT / "database/02_reference_data.sql").read_text()
S = API["components"]["schemas"]
OPS = [(p, m, o) for p, item in API["paths"].items() for m, o in item.items() if m in ("get", "post", "put", "patch", "delete")]


def sql_enum(table, column):
    body = re.search(rf"CREATE TABLE {table} \((.*?)\n\);", SQL, re.S).group(1)
    return set(re.findall(r"'([^']+)'", re.search(rf"CHECK \({column} IN\s*\((.*?)\)\)", body, re.S).group(1)))


def prop(schema, name):
    return S[schema]["properties"][name]["enum"]


@pytest.mark.parametrize("table,column,values", [
    ("daily_reports", "status", S["ReportStatus"]["enum"]),
    ("report_review_steps", "status", prop("ReviewStep", "status")),
    ("media_files", "kind", prop("MediaInput", "kind")),
    ("media_files", "upload_status", S["Media"]["allOf"][1]["properties"]["upload_status"]["enum"]),
    ("messages", "priority", S["Priority"]["enum"]),
    ("notifications", "type", prop("Notification", "type")),
    ("conversations", "type", S["ConversationType"]["enum"]),
    ("conversation_members", "role", S["GroupRole"]["enum"]),
    ("partnerships", "shared_from_status", prop("PartnershipInput", "shared_from_status")),
    ("organizations", "kind", prop("Organization", "kind")),
    ("departments", "type", prop("DepartmentInput", "type")),
    ("geographic_zones", "zone_type", prop("Zone", "zone_type")),
    ("devices", "platform", prop("DeviceInput", "platform")),
    ("users", "availability", S["Availability"]["enum"]),
    ("users", "language", S["Language"]["enum"]),
    ("review_workflow_steps", "approver_type",
     S["ReviewWorkflowInput"]["properties"]["steps"]["items"]["properties"]["approver_type"]["enum"]),
])
def test_memes_valeurs_que_la_base(table, column, values):
    assert set(values) == sql_enum(table, column)


def test_permissions_connues():
    known = set(re.findall(r"\('([a-z_]+\.[a-z_]+)'", REF.split("INSERT INTO roles")[0]))
    used = {o["x-permission"] for _, _, o in OPS if "x-permission" in o}
    assert used <= known, used - known


def test_roles_identiques():
    block = REF.split("INSERT INTO roles")[1].split(";")[0]
    assert set(S["RoleCode"]["enum"]) == set(re.findall(r"\('([a-z_]+)'", block))


def test_operations_de_synchronisation():
    ops = {o["x-sync-operation"]: o for _, _, o in OPS if "x-sync-operation" in o}
    assert set(ops) == sql_enum("sync_operations", "operation")
    for o in ops.values():
        refs = {p.get("$ref", "").rsplit("/", 1)[-1] for p in o["parameters"]}
        assert {"IdempotencyKey", "DeviceHeader"} <= refs


def test_erreurs_de_la_base_documentees():
    raised = set(re.findall(r"RAISE EXCEPTION '([A-Z_]+):", SQL)) - {"HISTORY_APPEND_ONLY"}   # jamais atteignable par l'API
    documented = set(re.findall(r"`([A-Z_]+)`", " ".join(r["description"] for r in API["components"]["responses"].values())))
    assert raised <= documented, raised - documented


def test_acces_public_limite_a_la_connexion():
    # L'adresse d'un fichier est chiffrée et ne vaut que 5 minutes
    public = {p for p, _, o in OPS if o.get("security") == []} - {"/files/{token}"}
    assert public == {"/auth/token", "/auth/session", "/auth/two-factor", "/auth/password/forgot", "/auth/password/reset"}
    for p, m, o in OPS:
        if o.get("security") != []:
            assert "401" in o["responses"], (p, m)
        if "x-permission" in o and m == "get":
            assert "403" in o["responses"], (p, m)
