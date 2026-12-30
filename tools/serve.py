"""Usage: python3 tools/serve.py [PORT]   Serves web/ on this computer only (default port 8765).

The ParquetLayer asks for parts of a file, and Python's own server ignores that. So this one answers `Range`."""
import functools, http.server, os, re, sys

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_): pass

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        path = self.translate_path(self.path)
        if not m or not any(m.groups()) or not os.path.isfile(path):
            return super().do_GET()
        size = os.path.getsize(path)
        if m[1]: first, last = int(m[1]), min(int(m[2] or size - 1), size - 1)
        else: first, last = max(0, size - int(m[2])), size - 1
        if first > last:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        with open(path, "rb") as f:
            f.seek(first)
            part = f.read(last - first + 1)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
        self.send_header("Content-Length", str(len(part)))
        self.end_headers()
        self.wfile.write(part)


def server(port):
    return http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Handler, directory=WEB))


if __name__ == "__main__":
    s = server(int(sys.argv[1]) if len(sys.argv) > 1 else 8765)
    print(f"http://127.0.0.1:{s.server_port}/")
    s.serve_forever()
