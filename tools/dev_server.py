"""Локальный сервер разработки (эмуляция Cloudflare Pages + Pages Functions + Workers KV).
Полезен, если на компьютере не установлен Node.js / Wrangler.

Запуск:
  python tools/dev_server.py               # PAIR_CODE по умолчанию: ROSE-2027, порт 8788
  PAIR_CODE=MYCODE python tools/dev_server.py
"""
from datetime import datetime, timezone
from email.parser import BytesParser
from email.policy import default as email_default
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import hmac
import json
import os
import sys
from urllib.parse import parse_qs, urlparse

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
WEB_DIR = os.path.join(ROOT_DIR, "web")


def load_pair_code():
    if os.environ.get("PAIR_CODE"):
        return os.environ["PAIR_CODE"].strip()
    dev_vars = os.path.join(ROOT_DIR, ".dev.vars")
    if os.path.exists(dev_vars):
        with open(dev_vars, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line.startswith("PAIR_CODE="):
                    return line.split("=", 1)[1].strip().strip("'\"")
    return "ROSE-2027"


PAIR_CODE = load_pair_code()


def now_iso():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def default_profile():
    return {
        "emoji": "💗",
        "status_text": "",
        "status_updated_at": None,
        "has_photo": False,
        "photo_updated_at": None,
        "lat": None,
        "lon": None,
        "tz": None,
        "location_updated_at": None,
    }


# Эмуляция Workers KV namespace COUPLE_KV в памяти ("state", "photo_partner1", "photo_partner2")
COUPLE_KV = {
    "state": json.dumps({
        "couple": {
            "name_partner1": "Фарзин",
            "name_partner2": "Анохид",
            "start_date": "2025-05-15",
            "meet_at": "2027-01-15T12:00:00+06:00",
            "updated_at": None,
        },
        "profiles": {
            "partner1": default_profile(),
            "partner2": default_profile(),
        },
    })
}


def normalize_user(raw):
    v = str(raw or "").strip().lower()
    if v in ("partner1", "a", "1"):
        return "partner1"
    if v in ("partner2", "b", "2"):
        return "partner2"
    return None


class PagesDevHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean = urlparse(path).path
        # Поддержка /tools/* и /ios/* для предпросмотра виджета
        if clean.startswith("/tools/") or clean.startswith("/ios/"):
            return os.path.join(ROOT_DIR, clean.lstrip("/").replace("/", os.sep))
        return os.path.join(WEB_DIR, clean.lstrip("/").replace("/", os.sep))

    def send_json(self, data, status=200):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def check_auth(self):
        code = self.headers.get("X-Pair-Code")
        if not code:
            auth = self.headers.get("Authorization", "")
            if auth.lower().startswith("bearer "):
                code = auth[7:]
        if not code:
            qs = parse_qs(urlparse(self.path).query)
            code = (qs.get("code") or [None])[0]
        ok = bool(code) and hmac.compare_digest(code.strip().upper(), PAIR_CODE.upper())
        if not ok:
            self.send_json({"error": "Неверный код пары"}, 401)
        return ok

    def read_state(self):
        return json.loads(COUPLE_KV["state"])

    def write_state(self, state):
        COUPLE_KV["state"] = json.dumps(state, ensure_ascii=False)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Pair-Code, Authorization")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/state":
            if not self.check_auth():
                return
            state = self.read_state()
            self.send_json({**state, "server_time": now_iso()})
            return

        if parsed.path.startswith("/api/photo/"):
            if not self.check_auth():
                return
            raw_user = parsed.path.split("/api/photo/", 1)[1].split("/")[0]
            user = normalize_user(raw_user)
            if not user:
                self.send_json({"error": "Неизвестный профиль"}, 400)
                return
            blob = COUPLE_KV.get(f"photo_{user}")
            if not blob:
                self.send_json({"error": "Фото ещё не загружено"}, 404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Cache-Control", "private, max-age=3600")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(blob)))
            self.end_headers()
            self.wfile.write(blob)
            return

        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/update":
            self.send_json({"error": "Not found"}, 404)
            return
        if not self.check_auth():
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw_body = self.rfile.read(length)
        ctype = self.headers.get("Content-Type", "")
        now = now_iso()
        state = self.read_state()

        if "multipart/form-data" in ctype.lower():
            msg = BytesParser(policy=email_default).parsebytes(
                f"Content-Type: {ctype}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + raw_body
            )
            fields = {}
            photo_bytes = None
            for part in msg.iter_parts():
                name = part.get_param("name", header="content-disposition")
                if name == "photo":
                    photo_bytes = part.get_payload(decode=True)
                elif name:
                    fields[name] = part.get_content()
            user = normalize_user(fields.get("user") or (parse_qs(parsed.query).get("user") or [None])[0])
            if not user or not photo_bytes:
                self.send_json({"error": "Укажите user и photo"}, 400)
                return
            COUPLE_KV[f"photo_{user}"] = photo_bytes
            state["profiles"][user]["has_photo"] = True
            state["profiles"][user]["photo_updated_at"] = now
            self.write_state(state)
            self.send_json({**state, "server_time": now})
            return

        body = json.loads(raw_body.decode("utf-8"))
        settings = body.get("settings") if isinstance(body.get("settings"), dict) else body
        for k in ("name_partner1", "name_partner2", "start_date", "meet_at"):
            if isinstance(settings.get(k), str) and settings[k].strip():
                state["couple"][k] = settings[k].strip()
                state["couple"]["updated_at"] = now

        if "user" in body:
            user = normalize_user(body["user"])
            if not user:
                self.send_json({"error": "Некорректный user"}, 400)
                return
            p = state["profiles"][user]
            if "emoji" in body or "status" in body:
                if body.get("emoji"):
                    p["emoji"] = str(body["emoji"]).strip()[:8]
                if isinstance(body.get("status"), str):
                    p["status_text"] = body["status"].strip()[:40]
                p["status_updated_at"] = now
            if body.get("lat") is not None and body.get("lon") is not None:
                p["lat"] = float(body["lat"])
                p["lon"] = float(body["lon"])
                if body.get("tz"):
                    p["tz"] = str(body["tz"]).strip()[:64]
                p["location_updated_at"] = now

        self.write_state(state)
        self.send_json({**state, "server_time": now})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8788
    srv = ThreadingHTTPServer(("127.0.0.1", port), PagesDevHandler)
    print(f"Couple Distance Widgets dev server → http://127.0.0.1:{port}/  (PAIR_CODE={PAIR_CODE})")
    srv.serve_forever()
