"""Local static dev server for web/ that exposes .env keys at /env.json."""
import http.server
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
ENV_PATH = ROOT / ".env"


def read_env_file():
    vals = {}
    if not ENV_PATH.exists():
        return vals
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


class CharmHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/env.json":
            env = read_env_file()
            key = (
                env.get("CARTO_API_KEY")
                or env.get("MAP_API_KEY")
                or os.environ.get("CARTO_API_KEY")
                or os.environ.get("MAP_API_KEY")
                or ""
            )
            sb_url = env.get("SUPABASE_URL") or os.environ.get("SUPABASE_URL") or ""
            sb_key = env.get("SUPABASE_ANON_KEY") or os.environ.get("SUPABASE_ANON_KEY") or ""
            body = json.dumps({
                "cartoApiKey": key,
                "supabaseUrl": sb_url,
                "supabaseAnonKey": sb_key,
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    server = http.server.ThreadingHTTPServer(("", port), CharmHandler)
    print(f"Serving web/ on http://localhost:{port}")
    server.serve_forever()
