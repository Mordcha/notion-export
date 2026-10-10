"""Acceptance checks for the unpacked Notion Export extension.

Drives Brave through the DevTools protocol with a temporary profile.
It does not open the user's Brave profile. --dump-dom does not exit on this Brave build.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BRAVE = Path(r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe")
HOSTS = [
    "https://www.notion.so/*",
    "https://notion.so/*",
    "https://*.notion.site/*",
    "https://notion.com/*",
    "https://*.notion.com/*",
]
RESULTS = []


def extension_id(key_b64: str) -> str:
    digest = hashlib.sha256(base64.b64decode(key_b64)).digest()
    alphabet = "abcdefghijklmnop"
    return "".join(alphabet[byte >> 4] + alphabet[byte & 15] for byte in digest[:16])


def record(name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append((name, ok, detail))
    status = "PASS" if ok else "FAIL"
    line = f"{status} {name}"
    if detail and not ok:
        line += " — " + detail.replace("\n", " ")[:500]
    print(line, flush=True)


def kill_tree(pid: int) -> None:
    subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)], capture_output=True, text=True)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class Cdp:
    def __init__(self, ws_url: str):
        parsed = urllib.parse.urlparse(ws_url)
        self.sock = socket.create_connection((parsed.hostname, parsed.port), timeout=10)
        key = base64.b64encode(os.urandom(16)).decode()
        request = (
            f"GET {parsed.path} HTTP/1.1\r\n"
            f"Host: {parsed.hostname}:{parsed.port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(request.encode())
        data = b""
        while b"\r\n\r\n" not in data:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("DevTools handshake failed")
            data += chunk
        self.buffer = b""
        self.next_id = 1
        self.events = []

    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass

    def _send(self, payload: bytes) -> None:
        mask = os.urandom(4)
        header = bytearray([0x81])
        length = len(payload)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header += struct.pack(">H", length)
        else:
            header.append(0x80 | 127)
            header += struct.pack(">Q", length)
        header += mask
        masked = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _read_exact(self, size: int) -> bytes:
        while len(self.buffer) < size:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("DevTools socket closed")
            self.buffer += chunk
        data, self.buffer = self.buffer[:size], self.buffer[size:]
        return data

    def _frame(self) -> bytes:
        while True:
            first, second = self._read_exact(2)
            opcode = first & 0x0F
            length = second & 0x7F
            if length == 126:
                length = struct.unpack(">H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", self._read_exact(8))[0]
            mask = self._read_exact(4) if second & 0x80 else None
            payload = self._read_exact(length) if length else b""
            if mask:
                payload = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
            if opcode == 0x9:
                self._send_control(0x8A, payload)
                continue
            if opcode == 0x8:
                raise ConnectionError("DevTools closed the socket")
            if opcode in (0x0, 0x1):
                return payload

    def _send_control(self, opcode: int, payload: bytes) -> None:
        mask = os.urandom(4)
        header = bytes([opcode, 0x80 | len(payload)]) + mask
        masked = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
        self.sock.sendall(header + masked)

    def call(self, method: str, params: dict | None = None, timeout: float = 20):
        message_id = self.next_id
        self.next_id += 1
        body = {"id": message_id, "method": method}
        if params:
            body["params"] = params
        self._send(json.dumps(body).encode())
        deadline = time.time() + timeout
        while time.time() < deadline:
            self.sock.settimeout(max(0.2, deadline - time.time()))
            message = json.loads(self._frame())
            if message.get("id") == message_id:
                if "error" in message:
                    raise RuntimeError(json.dumps(message["error"]))
                return message.get("result", {})
            if "method" in message:
                self.events.append(message)
        raise TimeoutError(method)

    def evaluate(self, expression: str):
        result = self.call("Runtime.evaluate", {
            "expression": expression,
            "returnByValue": True,
            "awaitPromise": True,
        })
        details = result.get("result", {})
        if details.get("subtype") == "error" or result.get("exceptionDetails"):
            raise RuntimeError(json.dumps(result.get("exceptionDetails") or details))
        return details.get("value")


class Browser:
    def __init__(self, profile: Path, extension: bool):
        self.profile = profile
        self.port = free_port()
        args = [
            str(BRAVE),
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-sync",
            "--allow-file-access-from-files",
            f"--remote-debugging-port={self.port}",
            f"--user-data-dir={profile}",
            "about:blank",
        ]
        if extension:
            args[1:1] = [
                "--disable-features=DisableLoadExtensionCommandLineSwitch",
                f"--load-extension={ROOT}",
                f"--disable-extensions-except={ROOT}",
            ]
        else:
            args.insert(1, "--disable-extensions")
        self.proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self._wait_port()

    def close(self) -> None:
        kill_tree(self.proc.pid)

    def _wait_port(self) -> None:
        deadline = time.time() + 20
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"Brave exited early ({self.proc.returncode})")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json/version", timeout=1) as response:
                    response.read()
                    return
            except OSError:
                time.sleep(0.2)
        raise TimeoutError("DevTools port did not open")

    def open_page(self, url: str) -> Cdp:
        quoted = urllib.parse.quote(url, safe=":/?&=%")
        request = urllib.request.Request(f"http://127.0.0.1:{self.port}/json/new?{quoted}", method="PUT")
        with urllib.request.urlopen(request, timeout=10) as response:
            target = json.loads(response.read().decode())
        page = Cdp(target["webSocketDebuggerUrl"])
        page.call("Runtime.enable")
        page.call("Page.enable")
        return page

    def wait_eval(self, url: str, ready: str, expression: str, timeout: float = 30):
        page = self.open_page(url)
        try:
            deadline = time.time() + timeout
            last = None
            while time.time() < deadline:
                try:
                    last = page.evaluate(ready)
                except Exception as error:
                    last = repr(error)
                    time.sleep(0.25)
                    continue
                if last:
                    value = page.evaluate(expression)
                    problems = [event for event in page.events if event.get("method") == "Runtime.exceptionThrown"]
                    return value, problems
                time.sleep(0.25)
            problems = [event.get("params", {}) for event in page.events if "exception" in event.get("method", "")]
            raise TimeoutError(f"page not ready; last={last!r}; events={json.dumps(problems)[:400]}")
        finally:
            page.close()

    def print_pdf(self, url: str) -> bytes:
        page = self.open_page(url)
        try:
            deadline = time.time() + 15
            while time.time() < deadline:
                if page.evaluate("document.readyState") == "complete":
                    break
                time.sleep(0.1)
            page.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
            options = {
                "landscape": False,
                "displayHeaderFooter": False,
                "printBackground": True,
                "scale": 1,
                "paperWidth": 8.5,
                "paperHeight": 11,
                "marginTop": 0,
                "marginBottom": 0,
                "marginLeft": 0,
                "marginRight": 0,
                "preferCSSPageSize": True,
            }
            try:
                result = page.call("Page.printToPDF", {**options, "transferMode": "ReturnAsBase64"}, timeout=30)
            except RuntimeError:
                result = page.call("Page.printToPDF", options, timeout=30)
            if not result.get("data"):
                raise RuntimeError("printToPDF returned no data")
            return base64.b64decode(result["data"])
        finally:
            page.close()


SNAPSHOT = """
(() => {
  const result = document.getElementById('result');
  const title = document.getElementById('page-title');
  return JSON.stringify({
    ready: document.documentElement.dataset.ready || '',
    notion: document.documentElement.dataset.notion || '',
    exportDisabled: document.documentElement.dataset.exportDisabled || '',
    pageSize: document.documentElement.dataset.pageSize || '',
    margin: document.documentElement.dataset.margin || '',
    pageNumbers: document.documentElement.dataset.pageNumbers || '',
    askWhereToSave: document.documentElement.dataset.askWhereToSave || '',
    done: result ? (result.dataset.done || '') : '',
    ok: result ? (result.dataset.ok || '') : '',
    text: result ? result.textContent : '',
    title: title ? title.textContent : '',
    body: document.body ? document.body.innerText.slice(0, 500) : ''
  });
})()
"""


def check_export_flow() -> None:
    build = (ROOT / "build" / "build.js").read_text(encoding="utf-8")
    worker = (ROOT / "background" / "service-worker.js").read_text(encoding="utf-8")
    options = (ROOT / "options" / "options.html").read_text(encoding="utf-8")
    record(
        "pdf is printed in the export window",
        "printTabToPdfBase64" in build
        and "getCurrent" in build
        and "waitForPaint" in build
        and "pdfReady" not in build
        and "printTabToPdfBase64" not in worker
        and "chrome.debugger" not in worker,
    )
    record(
        "export window is focused",
        "focused: true" in worker and "active: false" not in worker and 'type: "popup"' in worker,
    )
    record(
        "save location follows the preference",
        "askWhereToSave" in build
        and "saveAs:" in build
        and "Choose where to save the PDF." in build
        and "Choose where to save the Word file." in build
        and "Save was canceled." in build
        and 'id="ask-where"' in options,
    )


def check_manifest() -> str:
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    ok = (
        manifest.get("manifest_version") == 3
        and manifest.get("name") == "Notion Export"
        and manifest.get("version") == "0.1.1"
        and manifest.get("host_permissions") == HOSTS
        and manifest["content_scripts"][0]["matches"] == HOSTS
        and manifest["content_scripts"][0]["js"] == ["content/extract.js"]
    )
    record("manifest shape", ok)
    required = [
        "background/service-worker.js",
        "build/build.html",
        "build/build.js",
        "popup/popup.html",
        "popup/popup.js",
        "options/options.html",
        "options/options.js",
        "content/extract.js",
        "print/print.css",
        "lib/docx.js",
        "lib/html.js",
        "lib/print-pdf.js",
        "icons/icon16.png",
        "icons/icon128.png",
    ]
    missing = [path for path in required if not (ROOT / path).exists()]
    record("required files", not missing, ", ".join(missing))
    extract = (ROOT / "content" / "extract.js").read_text(encoding="utf-8")
    record("content script is classic", not extract.lstrip().startswith("import"))
    ext_id = extension_id(manifest["key"])
    record("extension id", len(ext_id) == 32, ext_id)
    return ext_id


def ensure_pypdf():
    try:
        from pypdf import PdfReader
        return PdfReader
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "pypdf"])
        from pypdf import PdfReader
        return PdfReader


def placed(cm, tm):
    a1, b1, c1, d1, e1, f1 = (float(value) for value in cm)
    a2, b2, c2, d2, e2, f2 = (float(value) for value in tm)
    x = a1 * e2 + c1 * f2 + e1
    y = b1 * e2 + d1 * f2 + f1
    return x, y


def pdf_chunks(data: bytes, reader_cls):
    import io
    reader = reader_cls(io.BytesIO(data))
    pages = []
    for page in reader.pages:
        items = []

        def visitor(text, cm, tm, font_dict, font_size, bucket=items):
            if text:
                x, y = placed(cm, tm)
                bucket.append((x, y, text))

        page.extract_text(visitor_text=visitor)
        pages.append(items)
    return pages


def find_marker(pages, marker: str):
    hits = []
    for index, items in enumerate(pages):
        matched = False
        for x, y, text in items:
            if marker in text:
                hits.append((index, x, y))
                matched = True
                break
        if matched:
            continue
        acc = ""
        anchor = None
        for x, y, text in items:
            if anchor is None:
                anchor = (x, y)
            acc += text
            if marker in acc:
                hits.append((index, anchor[0], anchor[1]))
                break
    return hits


def assert_x(name: str, data: bytes, marker: str, expected: float, reader_cls) -> None:
    if len(data) < 64:
        record(name, False, "PDF was empty")
        return
    pages = pdf_chunks(data, reader_cls)
    hits = find_marker(pages, marker)
    if not hits:
        sample = pages[0][:8] if pages else []
        record(name, False, f"missing {marker}; sample {sample}")
        return
    _page, x, y = hits[0]
    ok = abs(x - expected) <= 6
    record(name, ok, "" if ok else f"x={x:.1f} y={y:.1f} expected {expected}")


def check_same_page(name: str, data: bytes, left: str, right: str, reader_cls, upper: bool) -> None:
    pages = pdf_chunks(data, reader_cls)
    first = find_marker(pages, left)
    second = find_marker(pages, right)
    if not first or not second:
        sample = [(index, items[:5]) for index, items in enumerate(pages)]
        record(name, False, f"markers {first} {second}; sample {sample}")
        return
    same = first[0][0] == second[0][0]
    high_enough = (not upper) or first[0][2] > 400
    record(name, same and high_enough, "" if same and high_enough else f"{left} {first[0]} {right} {second[0]}")


def test_pages(browser: Browser, ext_id: str) -> None:
    base = f"chrome-extension://{ext_id}"
    try:
        value, _problems = browser.wait_eval(
            f"{base}/test/selftest.html",
            "document.getElementById('result') && document.getElementById('result').dataset.done === '1'",
            SNAPSHOT,
            timeout=45,
        )
        snapshot = json.loads(value)
        if snapshot.get("ok") == "1":
            record("self-test", True)
        else:
            record("self-test", False, snapshot.get("text") or snapshot.get("body") or "")
    except Exception as error:
        record("self-test", False, str(error))

    try:
        value, _problems = browser.wait_eval(
            f"{base}/popup/popup.html",
            "document.documentElement.dataset.ready === '1'",
            SNAPSHOT,
            timeout=15,
        )
        snapshot = json.loads(value)
        ok = (
            snapshot.get("title") == "This page is not a Notion page."
            and snapshot.get("notion") == "0"
            and snapshot.get("exportDisabled") == "1"
        )
        record("popup off Notion", ok, "" if ok else json.dumps(snapshot)[:400])
    except Exception as error:
        record("popup off Notion", False, str(error))

    try:
        value, _problems = browser.wait_eval(
            f"{base}/options/options.html",
            "document.documentElement.dataset.ready === '1'",
            SNAPSHOT,
            timeout=15,
        )
        snapshot = json.loads(value)
        ok = (
            snapshot.get("pageSize") == "letter"
            and snapshot.get("margin") == "0.60"
            and snapshot.get("pageNumbers") == "0"
            and snapshot.get("askWhereToSave") == "1"
            and "Body is Georgia 11 pt. Headings are Calibri." in snapshot.get("body", "")
        )
        record("options defaults", ok, "" if ok else json.dumps(snapshot)[:400])
    except Exception as error:
        record("options defaults", False, str(error))

def test_storage_relaunch(ext_id: str) -> None:
    profile = Path(tempfile.mkdtemp(prefix="notion-export-storage-"))
    base = f"chrome-extension://{ext_id}"
    first = Browser(profile, extension=True)
    try:
        value, _problems = first.wait_eval(
            f"{base}/test/storage-write.html",
            "document.documentElement.dataset.ready === '1'",
            SNAPSHOT,
            timeout=15,
        )
        wrote = json.loads(value).get("text") == "wrote"
        record("storage write", wrote, "" if wrote else value)
    except Exception as error:
        record("storage write", False, str(error))
        return
    finally:
        first.close()
    time.sleep(0.8)
    second = Browser(profile, extension=True)
    try:
        value, _problems = second.wait_eval(
            f"{base}/test/storage-read.html",
            "document.documentElement.dataset.ready === '1'",
            SNAPSHOT,
            timeout=15,
        )
        saved = json.loads(json.loads(value).get("text") or "{}")
        prefs = saved.get("prefs", {})
        toggles = saved.get("toggles", {})
        ok = prefs.get("pageSize") == "a4" and prefs.get("marginInches") == 0.45 and prefs.get("pageNumbers") is True
        ok = ok and toggles.get("pdf") is False and toggles.get("word") is True
        record("storage relaunch", ok, "" if ok else json.dumps(saved))
    except Exception as error:
        record("storage relaunch", False, str(error))
    finally:
        second.close()


def test_pdfs(browser: Browser, reader_cls) -> None:
    cases = [
        ("pdf margin 0.6in", "margin-letter.html", "MARGIN_PROBE", 43.2),
        ("pdf margin 0.4in", "margin-narrow.html", "NARROW_PROBE", 28.8),
    ]
    for name, html_name, marker, expected in cases:
        try:
            data = browser.print_pdf((ROOT / "test" / html_name).resolve().as_uri())
            assert_x(name, data, marker, expected, reader_cls)
        except Exception as error:
            record(name, False, str(error))
    try:
        data = browser.print_pdf((ROOT / "test" / "keep-heading.html").resolve().as_uri())
        check_same_page("heading stays with next block", data, "HEADING_KEEP", "SHORT_FOLLOW", reader_cls, True)
    except Exception as error:
        record("heading stays with next block", False, str(error))
    try:
        data = browser.print_pdf((ROOT / "test" / "short-paragraph.html").resolve().as_uri())
        check_same_page("short paragraph stays intact", data, "SHORT_ALPHA", "SHORT_OMEGA", reader_cls, False)
    except Exception as error:
        record("short paragraph stays intact", False, str(error))
    try:
        data = browser.print_pdf((ROOT / "test" / "two-h1.html").resolve().as_uri())
        pages = pdf_chunks(data, reader_cls)
        first = find_marker(pages, "ALPHA_H1")
        second = find_marker(pages, "BETA_H1")
        ok = bool(first and second and first[0][0] == 0 and second[0][0] == 0)
        record("two H1s share the first page", ok, "" if ok else f"{first} {second}")
    except Exception as error:
        record("two H1s share the first page", False, str(error))


class ProbeHandler(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.end_headers()

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        self.server.payload = self.rfile.read(length)
        self.server.event.set()
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, fmt, *args):
        return


def test_extension_print(ext_id: str, reader_cls) -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 0), ProbeHandler)
    server.payload = None
    server.event = threading.Event()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    port = server.server_address[1]
    profile = Path(tempfile.mkdtemp(prefix="notion-export-probe-"))
    url = f"chrome-extension://{ext_id}/test/pdf-probe.html?port={port}&margin=0.60&size=letter"
    proc = subprocess.Popen(
        [
            str(BRAVE),
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-features=DisableLoadExtensionCommandLineSwitch",
            f"--user-data-dir={profile}",
            f"--load-extension={ROOT}",
            f"--disable-extensions-except={ROOT}",
            url,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        if not server.event.wait(40):
            record("extension printToPDF margin", False, "probe timed out")
            return
        payload = json.loads(server.payload.decode("utf-8"))
        if not payload.get("ok"):
            record("extension printToPDF margin", False, payload.get("error", "probe failed"))
            return
        assert_x("extension printToPDF margin", base64.b64decode(payload["data"]), "MARGIN_PROBE", 43.2, reader_cls)
    except Exception as error:
        record("extension printToPDF margin", False, str(error))
    finally:
        kill_tree(proc.pid)
        server.shutdown()


def main() -> int:
    if not BRAVE.exists():
        print(f"Brave not found at {BRAVE}")
        return 1
    subprocess.check_call([sys.executable, str(ROOT / "test" / "make_icons.py")])
    ext_id = check_manifest()
    check_export_flow()
    print(f"extension {ext_id}", flush=True)
    reader_cls = ensure_pypdf()
    profile = Path(tempfile.mkdtemp(prefix="notion-export-profile-"))
    browser = Browser(profile, extension=True)
    try:
        test_pages(browser, ext_id)
        test_pdfs(browser, reader_cls)
    finally:
        browser.close()
    test_storage_relaunch(ext_id)
    test_extension_print(ext_id, reader_cls)
    failed = [item for item in RESULTS if not item[1]]
    print(f"\n{len(RESULTS) - len(failed)} passed, {len(failed)} failed", flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
