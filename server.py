"""
server.py — Thin WSGI entrypoint kept so Procfile (`gunicorn server:app`) works cleanly.
All real application code lives in app.py, db.py, youtube_client.py, ideas.py, ai.py, and routes/.
"""

import os

from app import app  # noqa: F401

if __name__ == "__main__":
    debug = os.getenv("FLASK_DEBUG", "0") == "1"
    port = int(os.getenv("PORT", 5000))
    print(f"YT Tracker running at http://localhost:{port}")
    app.run(debug=debug, host="0.0.0.0", port=port)
