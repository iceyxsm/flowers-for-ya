#!/usr/bin/env python3
"""Share the garden from this machine.

Serves the site on a local port and opens a Cloudflare quick tunnel to it, so
anyone with the printed link can open the same garden. The public link lives
only while this script runs: it stops when you press Ctrl+C, and it changes
every time the script starts again.

    python3 share.py

Needs cloudflared on the PATH (no Cloudflare account is required):

    macOS   brew install cloudflared
    Linux   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
"""

import argparse
import functools
import glob
import os
import re
import shutil
import subprocess
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
TUNNEL_URL = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")


class PublicHandler(SimpleHTTPRequestHandler):
    """The site itself: dotfiles stay private and there is no file listing."""

    def translate_path(self, path):
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if any(part.startswith(".") for part in clean.split("/") if part):
            self.path = "/__private__"
        return super().translate_path(self.path)

    def list_directory(self, path):
        self.send_error(404, "File not found")
        return None


def main():
    sys.stdout.reconfigure(line_buffering=True)
    parser = argparse.ArgumentParser(description="Serve the garden and make it reachable from anywhere.")
    parser.add_argument("--port", type=int, default=int(os.environ.get("FLORA_PORT", "5176")),
                        help="local port to serve on (default: 5176)")
    args = parser.parse_args()

    cloudflared = shutil.which("cloudflared")
    if not cloudflared:
        # this machine keeps it in the nix store instead of on the PATH
        matches = sorted(glob.glob("/nix/store/*cloudflared*/bin/cloudflared"))
        cloudflared = matches[-1] if matches else None
    if not cloudflared:
        sys.exit("cloudflared is not installed - see the top of share.py for where to get it.")

    handler = functools.partial(PublicHandler, directory=ROOT)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError:
        sys.exit(f"port {args.port} is already in use - try: python3 share.py --port {args.port + 1}")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"Serving {ROOT} on http://127.0.0.1:{args.port}")

    tunnel = subprocess.Popen(
        [cloudflared, "tunnel", "--url", f"http://127.0.0.1:{args.port}", "--no-autoupdate"],
        stderr=subprocess.PIPE, text=True, bufsize=1,
    )

    url = None
    for line in tunnel.stderr:
        match = TUNNEL_URL.search(line)
        if match:
            url = match.group(0)
            break
    if not url:
        tunnel.terminate()
        server.shutdown()
        sys.exit("cloudflared did not report a public URL.")

    # keep draining cloudflared's log, or the pipe fills up and it stalls
    def drain():
        for _ in tunnel.stderr:
            pass
    threading.Thread(target=drain, daemon=True).start()

    print()
    print("  Your garden is public while this script runs:")
    print()
    print("    " + url)
    print()
    print("  Open that address, plant your garden and press Share - the link it")
    print("  copies works for anyone. Press Ctrl+C to stop sharing.")
    print()

    try:
        tunnel.wait()
    except KeyboardInterrupt:
        pass
    finally:
        tunnel.terminate()
        try:
            tunnel.wait(timeout=5)
        except subprocess.TimeoutExpired:
            tunnel.kill()
        server.shutdown()
        server.server_close()
        print("\nStopped sharing.")


if __name__ == "__main__":
    main()
