# Start bei Netzaussetzern (Peter 26.12.2026: „Fehler beim Start … Load failed“ an der Stuntbahn, dieselbe Schwachstelle hier). Die
# Live-Adresse zeigt auf einen https-Server hier, der einen Ordner ausliefert; der echte Service Worker läuft wie am Handy.
# Aufruf: WEBGL=swiftshader python3 tests/test_start_netz.py [ordner] [ordner_alt] [szenen]
#   Szenen: update oder haengt (brauchen ordner_alt), kurz,lang,modul,gleiter,knopf,offline
import sys, os, time, mimetypes
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from util import *
BASE = 'https://drpeterkalmar.github.io/hyperbahn/'
OHNE = '?vorwaermen=0'   # ohne Grafikkarte blockiert das Vorwärmen der Shader die Seite über eine Minute; am Laden ändert es nichts
NEU = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else ROOT
ALT = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] != '-' else None
SZENEN = (sys.argv[3] if len(sys.argv) > 3 else 'kurz,lang,modul,gleiter,knopf,offline').split(',')
AUTO = 'src/track/strecke1.js'   # Daten der Standard-Strecke: fehlt sie, gibt es keine Bahn
MODUL, GLEITER = 'src/ai/pilot.js', 'assets/gleiter/pfeil.glb'   # fest eingebundenes Modul; Modell mit Rückfall-Keil
for typ, e in (('application/wasm', '.wasm'), ('text/javascript', '.js'), ('image/ktx2', '.ktx2'), ('application/manifest+json', '.webmanifest'), ('image/webp', '.webp')): mimetypes.add_type(typ, e)
N = lambda v: int(os.environ.get('AUSSETZER', v))   # Zahl der Aussetzer je Fall überschreiben (Vergleich mit alten Versionen)
Z = {'dir': NEU, 'aus': {}, 'tot': False, 'n': 0, 'abbruch': 0}
class Hand(SimpleHTTPRequestHandler):
    # Eigener https-Server statt Playwright-Route: die Update-Abfrage nach sw.js läuft an Routen vorbei (sonst käme die echte Live-Version)
    def log_message(self, *a): pass
    def do_HEAD(self): self.do_GET()
    def do_GET(self):
        rel = self.path.split('#')[0].split('?')[0][len('/hyperbahn/'):] or 'index.html'
        if Z['tot'] or Z['aus'].get(rel, 0) > 0:
            if not Z['tot']: Z['aus'][rel] -= 1
            Z['abbruch'] += 1; self.close_connection = True
            return self.connection.close()   # Verbindung weg, keine Antwort
        p = os.path.join(Z['dir'], rel); Z['n'] += 1; da = os.path.isfile(p); d = open(p, 'rb').read() if da else b'nicht da'
        self.send_response(200 if da else 404); self.send_header('Content-Type', mimetypes.guess_type(p)[0] or 'application/octet-stream')
        self.send_header('Cache-Control', 'no-cache'); self.send_header('Content-Length', str(len(d))); self.end_headers()
        if self.command != 'HEAD': self.wfile.write(d)
def https_server():
    import ssl, subprocess, tempfile
    t = tempfile.mkdtemp(); c, k = os.path.join(t, 'c.pem'), os.path.join(t, 'k.pem')
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=drpeterkalmar.github.io', '-keyout', k, '-out', c], check=True, capture_output=True)
    x = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); x.load_cert_chain(c, k)
    class S(BigQueueServer):
        def finish_request(self, request, client_address): super().finish_request(x.wrap_socket(request, server_side=True), client_address)
        def handle_error(self, *a): pass
    srv = S(('127.0.0.1', 0), Hand); threading.Thread(target=srv.serve_forever, daemon=True).start(); return srv.server_address[1]
ZUSTAND = """() => { const L = document.querySelector('#startfehler'), k = document.querySelector('#startneu'), r = k && k.getBoundingClientRect();
  return { fertig: !L && !!(window.__app && __app.frames > 3 && window.__hb && __hb.bahn && __hb.plan), text: L ? (L.querySelector('p') || {}).textContent : '',
    knopf: r && r.width ? [Math.round(r.width), Math.round(r.height)] : null }; }"""
def warte(pg, s, bis=lambda z: z['fertig']):
    t0, texte, z = time.time(), [], {}; s = min(s, int(os.environ.get('WARTE', s)))
    while time.time() - t0 < s:
        try: z = pg.evaluate(ZUSTAND)
        except Exception: time.sleep(0.3); continue   # lädt gerade neu
        if z['text'] and (not texte or texte[-1] != z['text']): texte.append(z['text'])
        if bis(z) or ('Fehler beim Start' in z['text'] and not z['knopf'] and time.time() - t0 > 8 and z['text'].endswith('neu laden.')): break
        time.sleep(0.25)
    return z, round(time.time() - t0, 1), [t for t in texte if 'Fehler' in t or 'Netz' in t or 'Verbindung' in t]
rot = []
def pruefe(name, ok, *mehr):
    print('OK ' if ok else 'ROT', name, *mehr, flush=True)
    if not ok: rot.append(name)
with sync_playwright() as pw:
    port = https_server()
    b = pw.chromium.launch(args=ARGS + [f'--host-resolver-rules=MAP drpeterkalmar.github.io 127.0.0.1:{port}', '--ignore-certificate-errors'])
    ctx = b.new_context(viewport={'width': 390, 'height': 700}, device_scale_factor=0.5, is_mobile=True, has_touch=True, service_workers='allow', ignore_https_errors=True)
    if ALT: Z['dir'] = ALT
    pg = ctx.new_page(); pg.goto(BASE + OHNE, timeout=120000)
    z, dt, _ = warte(pg, 240); print('erster Start', z.get('fertig'), dt, 's', flush=True)
    pg.wait_for_function("navigator.serviceWorker.controller && caches.keys().then((k) => k.length > 0)", timeout=240000)
    warn = []
    def ohne_auto(u=AUTO): return pg.evaluate("(u) => caches.keys().then((ks) => Promise.all(ks.map((k) => caches.open(k).then((c) => c.delete(u)))))", u)
    def neu():   # jede Szene in frischer Seite, wie App zu und neu auf
        global pg
        pg.close(); pg = ctx.new_page(); pg.on('console', lambda m: warn.append(m.text[:120]) if 'Gleiter-Modell' in m.text else None)
        try: pg.goto(BASE + OHNE, timeout=120000)
        except Exception as e: print('  (', str(e).split('\n')[0][:90], ')')
    if ALT:
        if 'haengt' in SZENEN:   # Peters Lage: alte Version steht im Fehler, dann erscheint die neue (gesucht wird sie nur beim Öffnen)
            ohne_auto(); Z['aus'] = {AUTO: 1}; neu(); z, dt, f = warte(pg, 60); print('alte Version im Fehler:', f, flush=True); Z['aus'] = {}
        n0 = pg.evaluate('caches.keys()'); Z['dir'] = NEU; Z['n'] = 0
        if 'haengt' in SZENEN: ohne_auto(); Z['aus'] = {AUTO: 1}   # App ganz zu und neu auf: der alte Start scheitert noch einmal, die neue Version kommt trotzdem
        neu()
        t0 = time.time(); ziel = ''
        while time.time() - t0 < 240:
            try: ks = pg.evaluate('caches.keys()'); ziel = pg.evaluate("fetch('src/build.js').then((r) => r.text())")
            except Exception: time.sleep(1); continue
            if open(os.path.join(NEU, 'src/build.js')).read() == ziel: break
            time.sleep(2)
        z, dt, f = warte(pg, 240); time.sleep(3); z, dt2, f2 = warte(pg, 240)
        pruefe(('haengt' if 'haengt' in SZENEN else 'update') + ': neue Version da und gestartet', z.get('fertig') and open(os.path.join(NEU, 'src/build.js')).read() == ziel, n0, '→', ks, 'geladene Dateien', Z['n'], f + f2)
    if 'kurz' in SZENEN:
        ohne_auto(); Z['aus'] = {AUTO: 1}; Z['abbruch'] = 0; neu(); z, dt, f = warte(pg, 240)
        pruefe('kurz: 1 Aussetzer bei der Strecke → Spiel startet, keine Fehlermeldung', z.get('fertig') and not f, dt, 's', 'Abbrüche', Z['abbruch'], f)
    if 'lang' in SZENEN:
        ohne_auto(); Z['aus'] = {AUTO: N(9)}; Z['abbruch'] = 0; neu(); z, dt, f = warte(pg, 300)
        pruefe(f'lang: {N(9)} Aussetzer bei der Strecke → lädt selbst neu und startet', z.get('fertig'), dt, 's', 'Abbrüche', Z['abbruch'], f)
    if 'modul' in SZENEN:
        ohne_auto(MODUL); Z['aus'] = {MODUL: N(9)}; Z['abbruch'] = 0; neu(); z, dt, f = warte(pg, 300)
        pruefe(f'modul: fest eingebundenes Modul fehlt {N(9)}-mal → lädt selbst neu und startet', z.get('fertig'), dt, 's', 'Abbrüche', Z['abbruch'], f)
    if 'gleiter' in SZENEN:
        ohne_auto(GLEITER); Z['aus'] = {GLEITER: 1}; Z['abbruch'] = 0; warn.clear(); neu(); z, dt, f = warte(pg, 240); time.sleep(6)
        pruefe('gleiter: Modell kommt nach 1 Aussetzer, kein Ersatz-Keil', z.get('fertig') and not warn and Z['abbruch'] == 1, dt, 's', 'Abbrüche', Z['abbruch'], warn)
    if 'knopf' in SZENEN:
        ohne_auto(); Z['aus'] = {AUTO: 999}; neu(); z, dt, f = warte(pg, 300, lambda q: q['fertig'] or q['knopf'])
        pruefe('knopf: Netz bleibt weg → Knopf „Neu laden“, mindestens 48 px', bool(z.get('knopf')) and z['knopf'][1] >= 48, z, dt, 's', f)
        if z.get('knopf'):
            pg.screenshot(path=os.path.join(os.environ.get('TMPDIR', '.'), 'start_knopf.png')); Z['aus'] = {}; pg.tap('#startneu'); time.sleep(2); z, dt, f = warte(pg, 240)
            pruefe('knopf: Tipp, Netz wieder da → Spiel startet', z.get('fertig'), dt, 's')
    if 'offline' in SZENEN:
        try: pg.wait_for_function("navigator.serviceWorker.controller", timeout=120000); time.sleep(20)
        except Exception as e: print('  kein Service Worker nach dem Knopf', str(e)[:80])
        Z['tot'] = True; neu(); z, dt, f = warte(pg, 240); Z['tot'] = False
        pruefe('offline: ganz ohne Netz startet das Spiel aus dem Speicher', z.get('fertig'), dt, 's', f)
    b.close()
print('ROT:' if rot else 'alles grün', rot or ''); sys.exit(1 if rot else 0)
