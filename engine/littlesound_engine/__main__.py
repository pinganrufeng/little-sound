"""Start the engine: python -m littlesound_engine [--port N] [--token T] [--watch-parent]

Prints one line, LITTLESOUND_READY {"port": N, "token": "..."}, once it is listening.
"""
import argparse
import json
import secrets
import socket
import sys

import uvicorn

from .server import create_app, watch_parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--token", default=None)
    ap.add_argument("--data-dir", default=None)
    ap.add_argument("--watch-parent", action="store_true")
    a = ap.parse_args()
    token = a.token if a.token is not None else secrets.token_urlsafe(24)
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", a.port))
    port = sock.getsockname()[1]
    # Listen before announcing the port: the app connects as soon as it reads the
    # line below, and a slow PC may not have the server loop running yet. Until it
    # is, connections wait in the queue instead of being refused.
    sock.listen(128)
    app = create_app(token, a.data_dir)
    if a.watch_parent:
        watch_parent()
    print("LITTLESOUND_READY " + json.dumps({"port": port, "token": token}), flush=True)
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
    server.run(sockets=[sock])


if __name__ == "__main__":
    sys.exit(main())
