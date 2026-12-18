"""Run with Python Playwright and Chromium. No real row may leave this test.
--lookup permits only a read-only synthetic UHID lookup against Apps Script.
"""
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import json, sys, uuid, time, shutil
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HOST = 'www.silicon-doctor.com'
URL = 'https://' + HOST + '/tools/apache-2/'
lookup = '--lookup' in sys.argv
mode = 'normal'
writes, reads, errors = [], [], []
identifier = 'ZZTEST-' + uuid.uuid4().hex[:10]


def handle(route):
    req = route.request
    u = urlparse(req.url)
    if req.method == 'POST':
        # Strictly synthetic responses, including timeouts after dispatch.
        if u.hostname != 'script.google.com' or not req.post_data.startswith('{'):
            errors.append('unexpected POST')
            return route.abort()
        data = json.loads(req.post_data)
        writes.append((data['month'], data['sheetRow']))
        if mode == 'lost':
            return route.abort()
        return route.fulfill(json={'ok': mode != 'reject'}, headers={'Access-Control-Allow-Origin': '*'})
    if req.method != 'GET':
        return route.abort()
    if u.hostname == HOST:
        path = ROOT / u.path.lstrip('/')
        if path.is_dir():
            path = path / 'index.html'
        if path.is_file():
            return route.fulfill(path=path)
        return route.fulfill(status=404)
    if u.hostname == 'script.google.com':
        q = parse_qs(u.query)
        if q.get('action') != ['check'] or not q.get('uhid',[''])[0].startswith('ZZTEST-'):
            errors.append('unexpected lookup')
            return route.abort()
        reads.append(q['uhid'][0])
        if lookup:
            return route.continue_()
        if mode == 'fallback':
            if 'cb' not in q:
                return route.abort()
            msg = {'__APACHE_BRIDGE__':True,'cb':q['cb'][0],'data':{'ok':True,'duplicate':False}}
            return route.fulfill(content_type='text/html',body='<script>top.postMessage('+json.dumps(msg)+',"*")</script>')
        reply = {'ok':True, 'duplicate':mode=='duplicate','month':q['month'][0]}
        if mode == 'malformed':
            reply = {'ok':True}
        if mode == 'denied':
            reply = {'ok':False,'error':'Unauthorized'}
        return route.fulfill(json=reply, headers={'Access-Control-Allow-Origin':'*'})
    if lookup and u.hostname == 'script.googleusercontent.com':
        return route.continue_()
    return route.fulfill(content_type='text/html',body='')


def enter(uid):
    frame.evaluate("""uid => {
      const values={patientName:'SYNTHETIC TEST',age:50,gcs:15,diagnosis:'Test',
        sex:'Male',tempF:98.6,map:80,hr:80,rr:16,na:140,k:4,ph:7.4,pao2:90,cr:1,wbc:8,hct:40};
      for(const [key,value] of Object.entries(values)){
        const e=document.getElementById(key);e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));
      }
      document.querySelector('input[name=mortality][value=N]').click();
      const input=document.getElementById('uhid');
      input.focus();input.value=uid;input.dispatchEvent(new Event('input',{bubbles:true}));input.blur();
      document.querySelector('[data-calculator-step="3"]').click();
    }""",uid)
    frame.wait_for_function("!document.getElementById('btnSubmit').disabled")


def load():
    page.goto(URL,wait_until='domcontentloaded')
    page.wait_for_selector('iframe.ready')
    return page.locator('iframe').first.element_handle().content_frame()


def submit(expected):
    frame.evaluate("()=>{const b=document.getElementById('btnSubmit'); b.click();b.click()}")
    try:
        page.wait_for_function("s=>document.querySelector('#status').textContent.includes(s)",arg=expected,timeout=100000 if lookup else 8000)
    except Exception:
        print('status',page.locator('#status').inner_text(), 'counts',len(reads),len(writes))
        raise


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width':390,'height':844},is_mobile=True)
    page.route('**/*',handle)
    page.on('pageerror',lambda e:errors.append(e.name))
    page.on('dialog',lambda d:d.dismiss())
    frame = load()
    started = time.monotonic()
    enter(identifier)
    submit('confirmed the APACHE II')
    assert len(writes)==1 and len(reads)==1 and writes[0][1][0]==identifier
    assert len(writes[0][1]) == 9 and writes[0][1][6] == 2 and writes[0][1][8]=='N'
    print('PASS blur + double submit, one lookup, one simulated 9-column write, receipt', round(time.monotonic()-started,2),'s')
    if not lookup:
        frame=load()
        enter(identifier)
        submit('Already submitted')
        assert len(writes)==1
        for mode in ['duplicate','malformed','denied']:
            frame=load()
            enter(identifier+mode)
            if mode == 'duplicate':
                frame.wait_for_function("document.querySelector('#dupIndicator').dataset.state==='duplicate'")
                page.wait_for_timeout(2300)  # Outlast the original dismiss timer.
                assert frame.eval_on_selector('#dupIndicator', "e=>e.style.display!=='none' && e.textContent.includes('Possible duplicate')")
            submit('No entry sent')
            assert len(writes)==1
        print('PASS reload, duplicate, incomplete check, access denial')
        for mode in ['lost','reject']:
            frame=load()
            enter(identifier+mode)
            count = len(writes)
            submit('has not confirmed')
            frame=load()
            enter(identifier+mode)
            submit('has not confirmed')
            assert len(writes)==count+1
        print('PASS lost or negative replies remain unconfirmed, no replay')
        mode='fallback'
        frame=load()
        enter(identifier+'fallback')
        frame.wait_for_function("document.querySelector('#dupIndicator').dataset.state==='none'")
        print('PASS direct failure with Google iframe fallback')
    browser.close()
    assert not errors, errors
