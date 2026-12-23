"""
app.py — YT Tracker Flask application factory and auth gate.
"""

from __future__ import annotations

import gzip
import hashlib
import os
from datetime import timedelta

from dotenv import load_dotenv
from flask import Flask, jsonify, redirect, request, send_from_directory
from flask_cors import CORS

load_dotenv()

from routes import auth as auth_routes
from routes import channels as channels_routes
from routes import ideas as ideas_routes
from routes import jobs as jobs_routes
from routes import plan as plan_routes
from routes import settings as settings_routes
from routes import shared as shared_routes

_GZIP_MIN_BYTES = 512
_GZIP_MIME_PREFIXES = (
    "application/json",
    "application/javascript",
    "text/",
    "image/svg+xml",
)


def _build_secret_key() -> str:
    env_secret = os.getenv("SECRET_KEY", "").strip()
    if env_secret:
        return env_secret
    pw = os.getenv("APP_PASSWORD", "").strip()
    if pw:
        return hashlib.sha256(f"yt-tracker-session:{pw}".encode("utf-8")).hexdigest()
    return os.urandom(32).hex()


def create_app() -> Flask:
    app = Flask(__name__, static_folder="static")
    app.secret_key = _build_secret_key()
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=os.getenv("SESSION_COOKIE_SECURE", "0") == "1",
        PERMANENT_SESSION_LIFETIME=timedelta(days=14),
    )

    origins = [
        o.strip()
        for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5000,http://127.0.0.1:5000").split(",")
        if o.strip()
    ]
    CORS(app, origins=origins, supports_credentials=True)

    @app.after_request
    def _utf8_and_gzip(response):
        ct = response.content_type or ""
        if ("javascript" in ct or "css" in ct) and "charset" not in ct:
            base = ct.split(";")[0].strip()
            response.content_type = f"{base}; charset=utf-8"
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "same-origin")

        if (
            response.status_code == 200
            and not response.direct_passthrough
            and "Content-Encoding" not in response.headers
            and "gzip" in (request.headers.get("Accept-Encoding") or "").lower()
            and any(ct.startswith(p) for p in _GZIP_MIME_PREFIXES)
        ):
            raw = response.get_data()
            if len(raw) >= _GZIP_MIN_BYTES:
                compressed = gzip.compress(raw, compresslevel=5)
                if len(compressed) < len(raw):
                    response.set_data(compressed)
                    response.headers["Content-Encoding"] = "gzip"
                    response.headers["Content-Length"] = str(len(compressed))
                    vary = response.headers.get("Vary", "")
                    if "accept-encoding" not in vary.lower():
                        response.headers["Vary"] = f"{vary}, Accept-Encoding" if vary else "Accept-Encoding"
        return response

    @app.before_request
    def _require_login():
        path = request.path
        if path in ("/ping", "/login", "/api/auth/login", "/api/auth/logout", "/api/auth/status"):
            return None
        if path == "/api/jobs/daily-update":
            # Protected by JOB_SECRET inside the route handler
            return None
        if not auth_routes.is_auth_enabled():
            return None
        if auth_routes.is_request_authed():
            return None
        if path.startswith("/api/"):
            return jsonify({"error": "Please sign in first."}), 401
        if path.startswith("/static/"):
            return jsonify({"error": "Please sign in first."}), 401
        return redirect("/login")

    app.register_blueprint(auth_routes.bp)
    app.register_blueprint(channels_routes.bp)
    app.register_blueprint(ideas_routes.bp)
    app.register_blueprint(plan_routes.bp)
    app.register_blueprint(settings_routes.bp)
    app.register_blueprint(jobs_routes.bp)

    @app.route("/ping")
    def ping():
        return "ok", 200

    @app.route("/")
    def index():
        return send_from_directory(app.static_folder, "index.html")

    shared_routes.start_background_warmup()
    return app


app = create_app()
