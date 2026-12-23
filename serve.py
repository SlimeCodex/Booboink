"""Serve site/ over HTTPS on the local network, so a phone browser allows the motion sensor. Stdlib only.

python serve.py [port]   (the first run makes a self-signed certificate in out/ with Git's openssl)
"""
import shutil
import socket
import ssl
import subprocess
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 8443
CERT, KEY = ROOT / "out" / "cert.pem", ROOT / "out" / "key.pem"
GIT_OPENSSL = r"C:\Program Files\Git\usr\bin\openssl.exe"
# seconds a connection may stay silent, and how many may wait to be accepted
IDLE_S, BACKLOG = 15, 64


def certificate():
    """Create the self-signed pair once."""
    if CERT.exists() and KEY.exists():
        return
    CERT.parent.mkdir(exist_ok=True)
    openssl = shutil.which("openssl") or GIT_OPENSSL
    subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-subj", "/CN=booboink",
                    "-keyout", str(KEY), "-out", str(CERT)], check=True, capture_output=True)


class Fresh(SimpleHTTPRequestHandler):
    """Static files the browser must not cache, so a reload on the phone always gets every module as saved."""

    timeout = IDLE_S

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(ThreadingHTTPServer):
    """Each connection does its TLS handshake in its own thread.

    A phone browser opens spare connections and leaves them silent. With the handshake in the accept loop, one of
    those held up every other file and the page did not start.
    """

    request_queue_size = BACKLOG

    def __init__(self, address, handler, context):
        super().__init__(address, handler)
        self.context = context

    def get_request(self):
        sock, address = self.socket.accept()
        return self.context.wrap_socket(sock, server_side=True, do_handshake_on_connect=False), address


def lan_address():
    """This machine's address on the local network (a UDP connect sends nothing)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(("192.0.2.1", 80))
        return s.getsockname()[0]


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else PORT
    certificate()
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(CERT, KEY)
    httpd = Server(("0.0.0.0", port), partial(Fresh, directory=str(ROOT / "site")), ctx)
    print(f"open on the phone: https://{lan_address()}:{port}/?debug   (Ctrl+C stops)")
    httpd.serve_forever()


if __name__ == "__main__":
    main()
