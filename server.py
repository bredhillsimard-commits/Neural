"""Neural local server.

Serves the static site from this folder and relays the conversation to Claude.
The API key comes from ANTHROPIC_API_KEY in a `.env` file next to server.py
(or from the environment).
"""
import base64
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import anthropic

ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "8441"))
MODEL = "claude-opus-5-5"

# ElevenLabs: Neural's speaking voice. Optional — without a key the page falls
# back to the on-device Kokoro voice. Settings can be overridden in .env.
ELEVEN_API = "https://api.elevenlabs.io/v1/text-to-speech"
ELEVEN_DEFAULT_MODEL = "eleven_v4_turbo"           # fastest to first word; takes audio tags
ELEVEN_DEFAULT_VOICE = "pNInz6obpgDQGcFmaJgB"      # Adam: firm, level, neutral American (Daniel, British: onwK4e9ZLuTAKqWW03F9)
ELEVEN_DEFAULT_STABILITY = "1.0"                   # most stable: flat, controlled, machine-like delivery
ELEVEN_DEFAULT_SPEED = "0.9"                       # a little slower: measured, a process reporting itself
ELEVEN_FORMAT = "mp3_44100_128"

# Neural's fixed lines (welcomes, idle murmurs) are voiced once and kept here,
# so an installation running all day doesn't pay ElevenLabs again and again.
# Only Neural's own scripted text is kept; never anything the visitor said.
VOICE_CACHE = ROOT / ".voice-cache"


def eleven_config():
    voice = re.sub(r"[^A-Za-z0-9]", "", os.environ.get("ELEVENLABS_VOICE_ID", "") or ELEVEN_DEFAULT_VOICE)
    try:
        stability = float(os.environ.get("ELEVENLABS_STABILITY", "") or ELEVEN_DEFAULT_STABILITY)
    except ValueError:
        stability = 0.5
    try:
        speed = min(1.2, max(0.7, float(os.environ.get("ELEVENLABS_SPEED", "") or ELEVEN_DEFAULT_SPEED)))
    except ValueError:
        speed = 1.0
    return {
        "key": os.environ.get("ELEVENLABS_API_KEY", ""),
        "model": os.environ.get("ELEVENLABS_MODEL", "") or ELEVEN_DEFAULT_MODEL,
        "voice": voice,
        "stability": stability,
        "speed": speed,
    }


def eleven_speak(text):
    """Text (with audio tags) -> {"audio": base64 mp3, "alignment": {...} | None} or {"error": code}."""
    cfg = eleven_config()
    body = json.dumps({
        "text": text,
        "model_id": cfg["model"],
        "voice_settings": {"stability": cfg["stability"], "speed": cfg["speed"]},
    }).encode("utf-8")
    # word timings if the model offers them; otherwise plain audio
    for suffix in ("/with-timestamps", ""):
        url = f"{ELEVEN_API}/{cfg['voice']}{suffix}?output_format={ELEVEN_FORMAT}"
        req = urllib.request.Request(url, data=body, method="POST", headers={
            "xi-api-key": cfg["key"],
            "Content-Type": "application/json",
            "Accept": "application/json" if suffix else "audio/mpeg",
        })
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                data = r.read()
            if suffix:
                j = json.loads(data)
                return {"audio": j["audio_base64"], "alignment": j.get("alignment")}
            return {"audio": base64.b64encode(data).decode("ascii"), "alignment": None}
        except urllib.error.HTTPError as e:
            detail = e.read()[:400].decode("utf-8", "replace").lower()
            if e.code == 401:
                return {"error": "no_credits" if "quota" in detail else "bad_key"}
            if e.code == 402:
                return {"error": "no_credits"}
            if e.code == 429:
                return {"error": "rate_limited"}
            if suffix and e.code in (400, 404, 405, 422):
                continue          # timestamps not offered for this model: try plain audio
            print(f"[speak] ElevenLabs error {e.code}", flush=True)
            return {"error": "api_error", "status": e.code}
        except (urllib.error.URLError, TimeoutError, OSError, ValueError, KeyError):
            return {"error": "offline"}
    return {"error": "api_error"}

BLOCKED_SUFFIXES = (".py", ".md", ".sh", ".txt", ".example")
_client = None


def load_env():
    env_file = ROOT / ".env"
    if not env_file.is_file():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


def get_client():
    global _client
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        pass

    # ---- static -------------------------------------------------------
    def _blocked(self):
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        from urllib.parse import unquote
        path = unquote(path)
        segments = [s for s in path.split("/") if s]
        if any(s.startswith(".") for s in segments):
            return True
        return path.lower().endswith(BLOCKED_SUFFIXES)

    def end_headers(self):
        if not getattr(self, "_sse", False):
            self.send_header("Cache-Control", "no-cache")
        # cross-origin isolation: lets the on-device voice model run multi-threaded
        # (everything the page loads is same-origin, so this blocks nothing)
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        super().end_headers()

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/api/voice":
            cfg = eleven_config()
            body = json.dumps({"eleven": bool(cfg["key"]), "model": cfg["model"]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self._blocked():
            self.send_error(404)
            return
        super().do_GET()

    def list_directory(self, path):
        self.send_error(404)  # never show folder contents
        return None

    def do_HEAD(self):
        if self._blocked():
            self.send_error(404)
            return
        super().do_HEAD()

    # ---- api ----------------------------------------------------------
    def _json_error(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _bad(self):
        self._json_error(400, {"error": "bad_request"})

    def _send(self, obj):
        self.wfile.write(("data: " + json.dumps(obj) + "\n\n").encode("utf-8"))
        self.wfile.flush()

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        if length <= 0 or length > 65536:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None

    def _speak(self):
        data = self._read_json()
        text = data.get("text") if isinstance(data, dict) else None
        if not isinstance(text, str) or not text.strip() or len(text) > 1500:
            return self._bad()
        if not eleven_config()["key"]:
            return self._json_error(200, {"error": "no_key"})
        text = text.strip()
        cached = None
        if data.get("cache") is True:
            cfg = eleven_config()
            key = hashlib.sha256(f"{cfg['model']}|{cfg['voice']}|{cfg['stability']}|{cfg['speed']}|{text}".encode("utf-8")).hexdigest()
            cached = VOICE_CACHE / f"{key}.json"
            if cached.is_file():
                try:
                    result = json.loads(cached.read_text(encoding="utf-8"))
                    print(f"[speak] {len(text)} chars -> cached", flush=True)
                    return self._json_error(200, result)
                except (OSError, ValueError):
                    pass
        t0 = time.time()
        result = eleven_speak(text)
        print(f"[speak] {len(text)} chars -> {result.get('error', 'ok')} ({time.time() - t0:.2f}s)", flush=True)
        if cached is not None and "audio" in result:
            try:
                VOICE_CACHE.mkdir(exist_ok=True)
                cached.write_text(json.dumps(result), encoding="utf-8")
            except OSError:
                pass
        self._json_error(200, result)

    def do_POST(self):
        route = self.path.split("?", 1)[0]
        if route == "/api/speak":
            return self._speak()
        if route != "/api/talk":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self._bad()
        if length <= 0 or length > 65536:
            return self._bad()
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return self._bad()

        raw = data.get("messages") if isinstance(data, dict) else None
        if not isinstance(raw, list):
            return self._bad()
        messages = []
        for m in raw:
            if (not isinstance(m, dict) or m.get("role") not in ("user", "assistant")
                    or not isinstance(m.get("content"), str)):
                return self._bad()
            messages.append({"role": m["role"], "content": m["content"][:2000]})
        messages = messages[-24:]
        while messages and messages[0]["role"] != "user":
            messages.pop(0)
        if not messages or messages[-1]["role"] != "user":
            return self._bad()

        self._sse = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True

        try:
            self._talk(messages)
        except (BrokenPipeError, ConnectionResetError):
            return

    def _talk(self, messages):
        if not os.environ.get("ANTHROPIC_API_KEY"):
            self._send({"error": "no_key"})
            self._send({"done": True})
            return
        try:
            persona = (ROOT / "persona.md").read_text(encoding="utf-8").strip()
        except OSError:
            persona = ""
        persona = persona or "You are Neural."

        chars = 0
        try:
            with get_client().beta.messages.stream(
                model=MODEL,
                max_tokens=4000,  # replies are spoken and short; headroom for adaptive thinking
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",  # on a safety decline, the API retries on a fallback model
                output_config={"effort": "low"},  # conversational: keep latency down
                system=persona,
                messages=messages,
            ) as stream:
                for text in stream.text_stream:
                    chars += len(text)
                    self._send({"t": text})
                final = stream.get_final_message()
            if final.stop_reason == "refusal":
                self._send({"refusal": True})
            self._send({"done": True})
            print(f"[talk] {len(messages)} messages -> {chars} chars", flush=True)
        except (BrokenPipeError, ConnectionResetError):
            raise
        except anthropic.AuthenticationError:
            print("[talk] error: AuthenticationError (401)", flush=True)
            self._send({"error": "bad_key"})
            self._send({"done": True})
        except anthropic.RateLimitError:
            print("[talk] error: RateLimitError (429)", flush=True)
            self._send({"error": "rate_limited"})
            self._send({"done": True})
        except anthropic.APIConnectionError:
            print("[talk] error: APIConnectionError", flush=True)
            self._send({"error": "offline"})
            self._send({"done": True})
        except anthropic.APIStatusError as e:
            print(f"[talk] error: APIStatusError ({e.status_code})", flush=True)
            self._send({"error": "api_error", "status": e.status_code})
            self._send({"done": True})


def main():
    load_env()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Neural running at http://localhost:{PORT}")
    if os.environ.get("ANTHROPIC_API_KEY"):
        print("key: found")
    else:
        print("key: missing - add ANTHROPIC_API_KEY to .env")
    cfg = eleven_config()
    if cfg["key"]:
        print(f"voice: ElevenLabs ({cfg['model']})")
    else:
        print("voice: on-device Kokoro (add ELEVENLABS_API_KEY to .env for ElevenLabs)")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
