"""
routes/auth.py — Simple password login for YT Tracker.
"""

from __future__ import annotations

import hmac
import os

from flask import Blueprint, jsonify, redirect, request, session

bp = Blueprint("auth", __name__)

_LOGIN_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in — YT Tracker</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background:
        radial-gradient(ellipse 65% 50% at 50% 0%, rgba(255, 59, 48, 0.14), transparent 70%),
        linear-gradient(180deg, rgba(8, 8, 10, 0.78) 0%, #08080a 100%),
        #08080a;
      color: #f5f5f7;
      font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif;
      font-size: 14px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: rgba(17, 17, 20, 0.92);
      backdrop-filter: blur(18px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 16px;
      padding: 32px 28px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      font-size: 15px;
      margin-bottom: 22px;
      color: #f5f5f7;
    }
    .badge {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      background: #ff3b30;
      display: grid;
      place-items: center;
      color: #fff;
      font-size: 12px;
      box-shadow: 0 4px 16px rgba(255, 59, 48, 0.4);
    }
    h1 {
      font-size: 30px;
      font-weight: 700;
      margin: 0 0 8px;
      letter-spacing: -0.025em;
      line-height: 1.1;
    }
    h1 em {
      font-family: "Instrument Serif", Georgia, serif;
      font-style: italic;
      font-weight: 400;
      font-size: 34px;
    }
    p { margin: 0 0 22px; color: #a1a1aa; line-height: 1.55; }
    label { display: block; font-size: 13px; color: #d4d4d8; margin-bottom: 7px; font-weight: 500; }
    input {
      width: 100%;
      padding: 11px 14px;
      border-radius: 9px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: #08080a;
      color: #f5f5f7;
      font: inherit;
      font-size: 14px;
      outline: none;
      transition: border-color 140ms ease, box-shadow 140ms ease;
    }
    input:focus {
      border-color: #ff3b30;
      box-shadow: 0 0 0 3px rgba(255, 59, 48, 0.18);
    }
    button {
      width: 100%;
      margin-top: 16px;
      padding: 11px 16px;
      border: 0;
      border-radius: 9px;
      background: #ff3b30;
      color: #fff;
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(255, 59, 48, 0.32);
      transition: background 140ms ease, transform 120ms ease;
    }
    button:hover { background: #ff5147; }
    button:active { transform: scale(0.985); }
    .err {
      margin-top: 14px;
      padding: 10px 12px;
      border-radius: 8px;
      background: rgba(255, 59, 48, 0.12);
      border: 1px solid rgba(255, 59, 48, 0.35);
      color: #fca5a5;
      font-size: 13px;
      display: none;
    }
  </style>
</head>
<body>
  <form class="card" id="loginForm">
    <div class="brand">
      <div class="badge">▶</div>
      <span>YT Tracker</span>
    </div>
    <h1>Welcome <em>Back</em></h1>
    <p>Enter your password to open your tracked channels, video ideas, and plan.</p>
    <label for="pw">Password</label>
    <input id="pw" name="password" type="password" autocomplete="current-password" placeholder="Enter app password" required autofocus />
    <button type="submit">Sign in</button>
    <div class="err" id="err"></div>
  </form>
  <script>
    const form = document.getElementById('loginForm');
    const err = document.getElementById('err');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.style.display = 'none';
      const password = document.getElementById('pw').value;
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        window.location.href = '/';
      } else {
        const data = await res.json().catch(() => ({}));
        err.textContent = data.error || 'Wrong password. Please try again.';
        err.style.display = 'block';
      }
    });
  </script>
</body>
</html>
"""


def get_app_password() -> str:
    return os.getenv("APP_PASSWORD", "").strip()


def is_auth_enabled() -> bool:
    return bool(get_app_password())


def is_request_authed() -> bool:
    if not is_auth_enabled():
        return True
    return bool(session.get("authed") is True)


@bp.route("/login", methods=["GET"])
def login_page():
    if is_request_authed():
        return redirect("/")
    return _LOGIN_HTML, 200, {"Content-Type": "text/html; charset=utf-8"}


@bp.route("/api/auth/status", methods=["GET"])
def auth_status():
    return jsonify({
        "auth_required": is_auth_enabled(),
        "authenticated": is_request_authed(),
    })


@bp.route("/api/auth/login", methods=["POST"])
def auth_login():
    expected = get_app_password()
    if not expected:
        session["authed"] = True
        return jsonify({"success": True, "auth_required": False})

    body = request.get_json(silent=True) or {}
    provided = str(body.get("password") or "")
    if hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        session.clear()
        session["authed"] = True
        session.permanent = True
        return jsonify({"success": True})
    return jsonify({"success": False, "error": "Wrong password."}), 401


@bp.route("/api/auth/logout", methods=["POST"])
def auth_logout():
    session.clear()
    return jsonify({"success": True})
