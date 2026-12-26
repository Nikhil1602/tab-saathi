#!/usr/bin/env python3
"""Lets Tab Saathi use your own SonicDiar engine for voice control.

    pip install <the sonicdiar wheel from your GitHub release>
    python bridge.py --models D:/PROJECTS/godojo/audio-pipeline/models

SonicDiar listens to the microphone itself and everything stays on this computer. Each
recording it makes is deleted as soon as you stop listening.
"""
import argparse
import json
import math
import shutil
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    import sonicdiar as sd
except ImportError:
    sys.exit("The sonicdiar package isn't installed. Install the wheel from your GitHub release first.")

LANGUAGES = {"auto", "en", "hi", "mr", "bn", "ta", "te", "gu", "kn", "ml", "pa", "or", "ur"}
busy = threading.Lock()
args = None


def session_config(language):
    models = Path(args.models).resolve()
    indic = (models / "indicconformer" / "assets").is_dir() and not args.no_indic
    language = {"hinglish": "hi" if indic else "auto"}.get(language, language)
    return {
        "models_dir": str(models),
        "system": "none",
        "levels": True,
        "transcription": {
            "language": language if language in LANGUAGES else "auto",
            "whisper_model": args.whisper,
            "indic": indic,
            "indic_lm": "lm" if indic and (models / "lm").is_dir() else None,
            "gpu": args.gpu,
        },
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        """Only a browser extension on this computer may listen; no web site may."""
        host = (self.headers.get("host") or "").rsplit(":", 1)[0]
        origin = self.headers.get("origin") or ""
        return host in ("127.0.0.1", "localhost") and self.headers.get("x-tab-saathi") == "1" and origin.startswith("chrome-extension://")

    def do_POST(self):
        if not self.allowed():
            return self.reply(403, {"error": "Only Tab Saathi can use this."})
        if self.path != "/listen":
            return self.reply(404, {"error": "Unknown address."})
        try:
            size = min(int(self.headers.get("content-length") or 0), 4096)
            language = str(json.loads(self.rfile.read(size) or b"{}").get("language", "auto"))
        except (ValueError, AttributeError):
            return self.reply(400, {"error": "The request could not be read."})
        if not busy.acquire(blocking=False):
            return self.reply(409, {"error": "SonicDiar is already listening. Try again in a moment."})
        session = None
        try:
            try:
                session = sd.Session(session_config(language))
            except Exception as e:  # missing models, no microphone
                return self.reply(500, {"error": str(e)[:300]})
            self.send_response(200)
            self.send_header("content-type", "application/x-ndjson")
            self.end_headers()
            self.stream(session)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # Tab Saathi stopped listening
        finally:
            if session is not None:
                folder = session.journal_dir
                if session.running:
                    session.stop()
                shutil.rmtree(folder, ignore_errors=True)
            busy.release()

    def send(self, **message):
        self.wfile.write((json.dumps(message, ensure_ascii=False) + "\n").encode())
        self.wfile.flush()

    def stream(self, session):
        self.send(type="ready")
        while session.running:
            e = session.next_event(0.25)
            if e is None:
                self.send(type="level", level=0)  # also notices when Chrome has gone away
                continue
            kind = e["type"]
            if kind in ("permission_needed", "no_device"):
                self.send(type="error", message="No microphone is available.")
                return
            if e.get("source") != "mic":
                continue
            if kind == "level":
                loud = 0.0 if e["rms_dbfs"] is None else math.pow(10, max(-90.0, e["rms_dbfs"]) / 20) * 9
                self.send(type="level", level=round(min(1.0, loud), 3))
            elif kind in ("partial", "final"):
                self.send(type=kind, text=e.get("text") or "")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Use SonicDiar for voice control in Tab Saathi.")
    p.add_argument("--models", default="models", help="SonicDiar's models folder")
    p.add_argument("--whisper", default="ggml-small.bin", help="Whisper model file in that folder")
    p.add_argument("--no-indic", action="store_true", help="don't load IndicConformer (saves about 2.4 GB of memory)")
    p.add_argument("--gpu", action="store_true", help="only for GPU builds of SonicDiar")
    p.add_argument("--port", type=int, default=8770)
    args = p.parse_args()
    print(f"SonicDiar {sd.version()} is ready for Tab Saathi at http://127.0.0.1:{args.port}\nPress Ctrl+C to stop.")
    try:
        ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
