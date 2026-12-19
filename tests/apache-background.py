"""Exercise the actual APACHE II service worker and keepalive POST on loopback.
Replace the connection and pin before any page loads. Never use live Sheets.
"""
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import shutil
from threading import Event, Thread
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = root / 'target/apache-layout'
out.mkdir(parents=True, exist_ok=True)
writes, queries = [], []
checking, sending, release = Event(), Event(), Event()


class Local(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, data, mime='application/json'):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == '/sheet':
            q = parse_qs(u.query)
            assert q['auth'] == ['dummy']
            month=q['month'][0]
            if q.get('tag')==['LIST']:
                offset=int(q['offset'][0])
                assert q['limit']==['2']
                queries.append(offset)
                items=[dict(uhid='TEST-DUP' if i==5 else 'OTHER-'+str(i),
                            admissionDate='1/1/2020',rowNumber=i+2) for i in range(offset,offset+2)]
                return self.respond(json.dumps(dict(ok=True,total=6,returned=2,offset=offset,
                    month=month,patients=items)).encode())
            uid = q['uhid'][0]
            if uid == 'TEST-CHECK':
                checking.set()
                assert release.wait(12)
            return self.respond(json.dumps(dict(ok=True, month=month, duplicate=uid=='TEST-DUP',rows=[7] if uid=='TEST-DUP' else [])).encode())
        if u.path == '/away':
            return self.respond(b'<p>Other page</p>', 'text/html')
        file = (root / u.path.lstrip('/')).resolve()
        if file == root:
            file = root/'index.html'
        if u.path == '/tools/apache2':
            file = file.with_suffix('.html')
        if root not in file.parents or not file.is_file():
            return self.send_error(404)
        data = file.read_bytes()
        if file == root/'index.html':
            data = re.sub(rb"const ONLINE_WEBHOOK_URL =\s*'[^']+';", b"const ONLINE_WEBHOOK_URL = '"+endpoint+b"';", data)
            data = re.sub(rb"const ONLINE_SECRET =\s*'[^']+';", b"const ONLINE_SECRET = 'dummy';", data)
            assert endpoint in data and b"ONLINE_SECRET = 'dummy'" in data
        if file.name == 'delivery.js':
            data = re.sub(rb"const hospitalFingerprint = '[a-f0-9]+';",
                          b"const hospitalFingerprint = '"+hashlib.sha256(endpoint).hexdigest().encode()+b"';",data)
        self.respond(data, mimetypes.guess_type(str(file))[0] or 'application/octet-stream')

    def do_POST(self):
        assert self.path == '/sheet'
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert data['authToken'] == data['auth'] == 'dummy'
        assert len(data['sheetRow']) == 9
        writes.append(data['sheetRow'])
        sending.set()
        if data['sheetRow'][0] in ['TEST-POST', 'TEST-FALLBACK','TEST-RACE']:
            assert release.wait(12)
        self.respond(b'{"ok":true}')


def open_form(uid, age, workers=True):
    page = context.new_page()
    page.on('pageerror', lambda err: errors.append(err.name))
    page.set_default_timeout(8000)
    page.goto(site + '/tools/apache2')
    page.wait_for_selector('#entry.ready')
    if workers:
        page.wait_for_function("""async () => (await navigator.serviceWorker.getRegistration('/tools/apache-2/'))?.active?.state === 'activated'""")
    frame = page.locator('#entry').element_handle().content_frame()
    frame.evaluate("""([uhid,age]) => {
      const fields={patientName:'Synthetic test',age,gcs:15,diagnosis:'Test',uhid,
        sex:'Male',tempF:98.6,map:80,hr:80,rr:16,na:140,k:4,ph:7.4,pao2:90,cr:1,wbc:8,hct:40};
      for(const [key,value] of Object.entries(fields)){
        const e=document.getElementById(key);
        e.value=value;
        e.dispatchEvent(new Event('input',{bubbles:true}));
      }
      document.querySelector('input[name=mortality][value=N]').click();
      document.querySelector('[data-calculator-step="3"]').click();
    }""", [uid,age])
    assert frame.locator('#btnSubmit').is_enabled()
    assert ('pediatric' in frame.locator('#riskNote').inner_text()) == (age < 18)
    return page, frame


def send(frame):
    frame.evaluate("()=>{ const btn=document.querySelector('#btnSubmit'); btn.click(); btn.click(); }")


def receipt(page, n):
    page.wait_for_function("""n=>new Promise(resolve=>{
        const req=indexedDB.open('icu-apache-receipts');
        req.onsuccess=()=>{
          const db=req.result;
          if(!db.objectStoreNames.contains('delivery')) {db.close();resolve(false);return;}
          const all=db.transaction('delivery').objectStore('delivery').getAll();
          all.onsuccess=()=>{db.close();resolve(all.result.filter(r=>r.state==='saved').length===n &&
            !JSON.stringify(all.result).includes('TEST-'))};
        };
    })""",arg=n)
    assert len(writes) == n


with ThreadingHTTPServer(('127.0.0.1',0),Local) as http, ThreadingHTTPServer(('127.0.0.1',0),Local) as sheet, sync_playwright() as p:
    site = f'http://127.0.0.1:{http.server_port}'
    endpoint = f'http://127.0.0.1:{sheet.server_port}/sheet'.encode()
    for server in (http,sheet):
        Thread(target=server.serve_forever,daemon=True).start()
    browser = p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
    context = browser.new_context(viewport={'width':344,'height':882},is_mobile=True)
    observer = context.new_page()
    observer.goto(site+'/away')
    errors = []
    page,frame = open_form('TEST-CHECK',17)
    page.screenshot(path=out/'under18.png')
    # Clear the pending debounce and force the worker to start the check.
    frame.evaluate("document.querySelector('#uhid').dispatchEvent(new Event('input',{bubbles:true}))")
    send(frame)
    assert checking.wait(5)
    page.close()
    release.set()
    receipt(observer,1)
    assert writes[0][2] == 17
    print('PASS closed tab during duplicate lookup, saved age 17 once')
    release.clear()
    sending.clear()
    page,frame = open_form('TEST-POST',0)
    send(frame)
    assert sending.wait(5)
    page.goto(site+'/away')
    release.set()
    receipt(observer,2)
    assert writes[1][2] == 0
    page,frame = open_form('TEST-POST',0)
    send(frame)
    page.wait_for_function("document.querySelector('#status').textContent.includes('Already submitted')")
    receipt(observer,2)
    print('PASS left before reply, saved age zero once and blocked replay after reopening')
    page,frame = open_form('TEST-DUP',18)
    send(frame)
    page.wait_for_function("document.querySelector('#status').textContent.includes('No entry sent')")
    receipt(observer,2)
    count=len(queries)
    page.on('dialog',lambda d:d.accept())
    send(frame)
    page.wait_for_function("document.querySelector('#status').dataset.saved==='true'")
    receipt(observer,3)
    assert queries[count:]==[0,4,0,4]
    print('PASS duplicate needs explicit confirmation, then saves once')
    page,frame = open_form('TEST-INSTANT',120)
    frame.evaluate("()=>{document.querySelector('#btnSubmit').click(); top.location.href='/away'}")
    page.wait_for_url(site+'/away')
    receipt(observer,4)
    print('PASS immediate same-turn navigation after click')
    sending.clear()
    release.clear()
    tabA,first=open_form('TEST-RACE',40)
    tabB,second=open_form('TEST-RACE',40)
    send(first)
    send(second)
    assert sending.wait(6)
    release.set()
    receipt(observer,5)
    for tab in [tabA,tabB]:
        tab.wait_for_function("!document.querySelector('#next').hidden")
    assert len([row for row in writes if row[0]=='TEST-RACE'])==1
    print('PASS simultaneous tabs, double clicks and one shared receipt')
    context.close()
    context = browser.new_context(service_workers='block')
    sending.clear()
    release.clear()
    page,frame = open_form('TEST-FALLBACK',16,workers=False)
    send(frame)
    assert sending.wait(5)
    page.goto(site+'/away')
    release.set()
    assert len(writes)==6
    assert not errors,errors
    print('PASS restricted browser sent one POST, navigation while awaiting response')
    browser.close()
    http.shutdown()
    sheet.shutdown()
