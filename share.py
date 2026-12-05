#!/usr/bin/env python3
"""Share the garden from this machine.

Serves the site on a local port and opens a Cloudflare quick tunnel to it, so
anyone with the printed link can open the same garden. The public link lives
only while this script runs: it stops when you press Ctrl+C, and it changes
every time the script starts again.

    python3 share.py

cloudflared is the only thing this needs. If it is missing, the script works
out the system it is on (macOS, Linux or Windows), downloads the right build
for this user and keeps it in the user cache - no account, no admin rights.
"""

import argparse
import functools
import glob
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import threading
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
TUNNEL_URL = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")
RELEASES = "https://github.com/cloudflare/cloudflared/releases/latest/download/"
MANUAL = "https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"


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


def cache_dir():
    if os.name == "nt":
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "Flora")
    if sys.platform == "darwin":
        return os.path.expanduser("~/Library/Caches/flora")
    return os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "flora")


def executable_name():
    return "cloudflared.exe" if os.name == "nt" else "cloudflared"


def release_asset():
    """The file Cloudflare publishes for this system and CPU."""
    machine = platform.machine().lower()
    if os.name == "nt":
        return "cloudflared-windows-amd64.exe" if machine in ("amd64", "x86_64") else "cloudflared-windows-386.exe"
    if sys.platform == "darwin":
        return "cloudflared-darwin-arm64.tgz" if machine in ("arm64", "aarch64") else "cloudflared-darwin-amd64.tgz"
    if machine in ("arm64", "aarch64"):
        return "cloudflared-linux-arm64"
    if machine in ("armv7l", "armv6l", "arm"):
        return "cloudflared-linux-arm"
    return "cloudflared-linux-amd64"


def install_cloudflared(target):
    """Download cloudflared for this system into the user cache."""
    asset = release_asset()
    folder = os.path.dirname(target)
    os.makedirs(folder, exist_ok=True)
    part = os.path.join(folder, asset + ".part")
    print(f"cloudflared is not installed - downloading {asset} for this machine...")

    with urllib.request.urlopen(RELEASES + asset, timeout=120) as response, open(part, "wb") as out:
        shutil.copyfileobj(response, out)

    if asset.endswith(".tgz"):
        # macOS ships the binary inside a tarball
        with tarfile.open(part, "r:gz") as tar:
            member = next(m for m in tar.getmembers() if m.name.endswith("cloudflared"))
            member.name = os.path.basename(target)
            tar.extract(member, folder)
        os.remove(part)
    else:
        os.replace(part, target)

    if os.name != "nt":
        os.chmod(target, 0o755)

    # a build that cannot even print its version is no use for a tunnel
    check = subprocess.run([target, "--version"], capture_output=True, timeout=60)
    if check.returncode != 0:
        os.remove(target)
        raise RuntimeError((check.stderr or check.stdout).decode(errors="replace").strip() or "downloaded build does not run")
    print("cloudflared is ready.")
    return target


def find_cloudflared():
    found = shutil.which("cloudflared")
    if found:
        return found
    # this machine keeps it in the nix store instead of on the PATH
    nix = sorted(glob.glob("/nix/store/*cloudflared*/bin/cloudflared"))
    if nix:
        return nix[-1]
    local = os.path.join(cache_dir(), executable_name())
    if os.path.isfile(local) and (os.name == "nt" or os.access(local, os.X_OK)):
        return local
    try:
        return install_cloudflared(local)
    except Exception as err:
        sys.exit(f"could not download cloudflared: {err}\ninstall it yourself and run this again: {MANUAL}")


def main():
    sys.stdout.reconfigure(line_buffering=True)
    parser = argparse.ArgumentParser(description="Serve the garden and make it reachable from anywhere.")
    parser.add_argument("--port", type=int, default=int(os.environ.get("FLORA_PORT", "5176")),
                        help="local port to serve on (default: 5176)")
    args = parser.parse_args()

    cloudflared = find_cloudflared()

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
