"""יוצר את תמונות השיתוף (assets/og) מתוך tools/og/list.json שהבילד כותב.
   python3 tools/og/make.py          רק תמונות חסרות
   python3 tools/og/make.py --all    הכול מחדש"""
import functools, http.server, io, json, pathlib, sys, threading, zlib
from urllib.parse import urlencode
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
todo = [c for c in json.loads((ROOT / 'tools/og/list.json').read_text('utf8')) if '--all' in sys.argv or not (ROOT / c['f'][1:]).exists()]
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome')
    g = b.new_page(viewport={'width': 1200, 'height': 630})
    for c in todo:
        q = {'s': zlib.crc32(c['f'].encode()) % 9973 + 1}
        if c.get('t'):
            q.update(t=c['t'], k=c['k'], m='הרב אב״י לוריא')
        else:
            q['s'] = 7
        g.goto(f'http://127.0.0.1:{srv.server_port}/tools/og/card.html?' + urlencode(q), wait_until='networkidle')
        g.evaluate('document.fonts.ready')
        im = Image.open(io.BytesIO(g.screenshot())).convert('RGB')
        out = ROOT / c['f'][1:]
        out.parent.mkdir(exist_ok=True)
        im.save(out, quality=80, optimize=True, progressive=True)
    b.close()
print(f'{len(todo)} images')
