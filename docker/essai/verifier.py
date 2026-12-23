"""Vérifie une installation neuve de SYCO de bout en bout. Lancé par essai.sh, sans dépendance."""
import base64, hashlib, hmac, json, os, re, socket, ssl, struct, subprocess, sys, time, urllib.error, urllib.parse, urllib.request, uuid

BASE = "https://localhost:8443"
STATE = "tls/essai.json"  # gardé entre les deux passages, effacé avec le reste
TLS = ssl.create_default_context(cafile="tls/fullchain.pem")
DEVICE = "essai"
PASSWORD = "une phrase facile à retenir"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=TLS), NoRedirect, urllib.request.ProxyHandler({}))


def http(method, url, body=None, token=None, headers=None):
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
    request = urllib.request.Request(url if url.startswith("http") else BASE + url, data, method=method, headers={
        "Accept": "application/json", "Content-Type": "application/octet-stream" if isinstance(body, bytes) else "application/json",
        **({"Authorization": f"Bearer {token}"} if token else {}), **(headers or {})})
    try:
        answer = opener.open(request, timeout=60)
    except urllib.error.HTTPError as error:
        answer = error
    return answer.status, answer.headers, answer.read()


def api(method, path, body=None, token=None, headers=None, expect=(200, 201, 202, 204)):
    sending = {"Idempotency-Key": str(uuid.uuid4()), "X-Device-Id": DEVICE} if method == "POST" else {}
    status, _, content = http(method, "/api/v1" + path, body, token, {**sending, **(headers or {})})
    assert status in expect, f"{method} {path} : {status} {content[:500]!r}"
    return json.loads(content) if content else None


def check(name, ok, detail=""):
    print(("✓ " if ok else "✗ ") + name, "" if ok else detail, flush=True)
    if not ok:
        sys.exit(1)


def code(secret):
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest()
    at = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[at:at + 4])[0] & 0x7FFFFFFF) % 10**6:06d}"


def sign_in(secret=None):
    first = api("POST", "/auth/token", {"email": "admin@example.org", "password": PASSWORD, "device": {"id": DEVICE, "platform": "android"}})
    if secret:
        time.sleep(30 - time.time() % 30 + 1)  # un code ne sert qu'une fois
        first = api("POST", "/auth/two-factor", {"challenge": first["challenge"], "code": code(secret)})
    return first["token"]


def wait(path, token, field, busy):
    for _ in range(90):
        item = api("GET", path, token=token)
        if item[field] not in busy:
            return item
        time.sleep(1)
    sys.exit(f"✗ {path} reste en « {item[field]} »")


def upload(token, name, content):
    media = str(uuid.uuid4())
    api("POST", "/media", {"id": media, "kind": "document", "original_name": name, "mime_type": "text/plain", "byte_size": len(content),
                           "sha256": hashlib.sha256(content).hexdigest()}, token)
    api("PATCH", f"/media/{media}", content, token, {"Upload-Offset": "0"})
    api("POST", f"/media/{media}/complete", token=token)
    return media, wait(f"/media/{media}", token, "upload_status", ("pending", "uploading", "verifying"))["upload_status"]


def download(url):
    parts = urllib.parse.urlsplit(url)
    return http("GET", BASE + parts.path)[2]


def websocket(path):
    raw = TLS.wrap_socket(socket.create_connection(("localhost", 8443), 10), server_hostname="localhost")
    raw.sendall(f"GET {path} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                f"Sec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n\r\n".encode())
    raw.settimeout(10)
    text = b""
    while b"connection_established" not in text:
        part = raw.recv(4096)
        if not part:
            break
        text += part
    raw.close()
    return text


def compose(*args):
    return subprocess.run(["docker", "compose", *args], capture_output=True, text=True).stdout


if sys.argv[1] == "--apres":
    state = json.load(open(STATE))
    token = sign_in(state["secret"])
    check("Le compte et le second facteur sont toujours là", bool(token))
    check("Le fichier est toujours dans Garage", download(api("GET", f"/media/{state['media']}/content", token=token)["url"]) == state["content"].encode())
    sys.exit()

# Entrée publique
status, headers, page = http("GET", "/connexion")
check("Le site répond en HTTPS", status == 200 and b"SYCO" in page, status)
check("En-têtes de sécurité du site", all(name in headers for name in ("Strict-Transport-Security", "Content-Security-Policy", "X-Content-Type-Options")), dict(headers))
script = re.search(rb'src="(/_next/static/[^"]+\.js)"', page)
check("Les fichiers du site sont servis", bool(script) and http("GET", script[1].decode())[0] == 200)
status, headers, _ = http("GET", "http://localhost:8080/connexion")
check("HTTP renvoie vers HTTPS", status == 308 and headers["Location"].startswith("https://"), status)
status, headers, _ = http("GET", "/api/v1/me")
check("L'API refuse sans connexion", status == 401 and "X-Powered-By" not in headers, (status, dict(headers)))
check("L'API interne du temps réel est fermée", http("GET", "/apps/syco/channels")[0] == 404)
check("La surveillance répond", http("GET", "/up")[0] == 200)
check("Le temps réel s'ouvre", b"connection_established" in websocket("/app/syco?protocol=7&client=essai&version=1"))

# Premier administrateur
link = urllib.parse.parse_qs(urllib.parse.urlsplit(sys.argv[1]).fragment)
api("POST", "/auth/password/reset", {"email": link["email"][0], "token": link["token"][0], "password": PASSWORD})
token = sign_in()
secret = api("POST", "/me/two-factor", {"current_password": PASSWORD}, token)["secret"]
api("POST", "/me/two-factor/confirm", {"code": code(secret)}, token)
check("Le premier administrateur se connecte et protège son compte", api("GET", "/me", token=token)["email"] == "admin@example.org")
logins = api("GET", "/me/logins", token=token)["data"]
check("L'adresse de la personne arrive jusqu'à Laravel", bool(logins[0]["ip_address"]) and logins[0]["ip_address"] != "127.0.0.1", logins[0])

# Tâches, antivirus, Garage, e-mails
content = "Compte rendu fictif"
media, state = upload(token, "note.txt", content.encode())
check("Un fichier sain passe l'antivirus et entre dans Garage", state == "ready", state)
check("Il se relit à l'identique", download(api("GET", f"/media/{media}/content", token=token)["url"]) == content.encode())
eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
check("Le faux virus de test est refusé", upload(token, "virus.txt", eicar.encode())[1] == "rejected")
for kind in ("pdf", "xlsx"):
    export = api("POST", "/exports", {"kind": "audit_log", "format": kind}, token)
    export = wait(f"/exports/{export['id']}", token, "status", ("queued", "running"))
    file = download(export["download_url"]) if export["status"] == "ready" else b""
    check(f"Le journal s'exporte en {kind}", file.startswith(b"%PDF" if kind == "pdf" else b"PK"), export)
api("POST", "/users", {"first_name": "Jean", "last_name": "Essai", "email": "jean@example.org", "is_active": True, "roles": [{"role": "field_agent"}]}, token)
for _ in range(30):
    mails = json.loads(http("GET", "http://localhost:8025/api/v1/messages")[2])["messages"]
    if mails:
        break
    time.sleep(1)
check("L'invitation part par e-mail", any(to["Address"] == "jean@example.org" for mail in mails for to in mail["To"]), mails)

# Cloisonnement des conteneurs
for service in ("api", "reverb", "worker", "scheduler"):
    env = compose("exec", "-T", service, "env")
    check(f"{service} ne connaît pas le compte propriétaire de la base", "APP_KEY" in env and "DB_OWNER" not in env)
    check(f"{service} ne tourne pas en administrateur", compose("exec", "-T", service, "id", "-u").strip() == "33")
check("api utilise le compte soumis à l'isolation", "DB_USERNAME=syco_app" in compose("exec", "-T", "api", "env"))
ports = compose("ps", "--format", "{{.Service}} {{.Ports}}")
check("Seul Nginx est ouvert vers l'extérieur", all("->" not in line or line.startswith(("nginx", "mailpit")) for line in ports.splitlines()), ports)
check("Le planificateur connaît ses tâches", "syco:remind" in compose("exec", "-T", "scheduler", "php", "artisan", "schedule:list"))

json.dump({"secret": secret, "media": media, "content": content}, open(STATE, "w"))
