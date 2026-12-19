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
        reply = {
            'reject': {'ok':False},
            'badrow': {'ok':False,'error':'Bad row: private data'},
            'unauthorized': {'ok':False,'error':'Unauthorized'},
            'protected': {'ok':False,'error':'Protected range private data',
                          'reqId':'12345678-1234-1234-1234-123456789abc'},
            'mismatch': {'ok':True,'month':'2000-01'},
            'duplicatewrite': {'ok':False,'tag':'duplicate_entry'}
        }.get(mode, {'ok':True})
        return route.fulfill(json=reply, headers={'Access-Control-Allow-Origin': '*'})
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


def check_review():
    note = frame.locator('#incompleteNote')
    submit_button = frame.locator('#btnSubmit')
    result = frame.locator('#resultsCard')
    assert not note.is_visible() and result.is_visible() and submit_button.is_enabled()

    def edit(key, value):
        frame.evaluate("""([key,value]) => {
          const e = document.getElementById(key);
          e.value=value;
          e.dispatchEvent(new Event('input',{bubbles:true}));
        }""", [key, value])

    # Move through every required text/numeric field from Review, including
    # the two nested observation tabs that Next can skip.
    for key in ['patientName','uhid','age','sex','admitDate','diagnosis','gcs',
                'tempF','map','hr','rr','pao2','ph','na','k','cr','wbc','hct']:
        value = frame.locator('#'+key).input_value()
        edit(key,'')
        assert submit_button.is_disabled() and note.is_visible() and not result.is_visible(), key
        note.locator('button').click()
        assert frame.locator('#'+key).is_visible(), key
        edit(key,value)
        frame.locator('[data-calculator-step="3"]').click()
        assert submit_button.is_enabled() and not note.is_visible(), key

    for key, invalid, valid in [('age','17','50'),('gcs','16','15'),('gcs','14.5','15'),
                                ('ph','8','7.404'),('hr','80.1','80'),('diagnosis','=1','Test')]:
        edit(key,invalid)
        assert submit_button.is_disabled() and note.is_visible(),key
        edit(key,valid)
        assert submit_button.is_enabled() and not note.is_visible(),key

    edit('ph','')
    edit('hco3','24.25')
    for key,value in [('cr','1.23'),('k','4.12'),('na','138.5'),('wbc','8.42'),
                      ('map','82.67'),('hct','42.57'),('tempF','98.62')]:
        edit(key,value)
    frame.evaluate("""document.querySelectorAll('input[name=fio2]')[1].click()""")
    assert submit_button.is_disabled() and 'gradient' in note.inner_text()
    edit('aagrad','124.5')
    assert submit_button.is_enabled() and not note.is_visible() and result.is_visible()
    submit_button.click()
    page.wait_for_function("document.querySelector('#status').dataset.saved==='true'")
    page.wait_for_timeout(250)
    assert submit_button.is_disabled() and not note.is_visible()
    print('PASS 18 missing fields, correction navigation, bounds, decimals, high FiO2, HCO3 and save lock')


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width':390,'height':844},is_mobile=True)
    page.route('**/*',handle)
    page.on('pageerror',lambda e:errors.append(e.name))
    page.on('dialog',lambda d:d.dismiss())
    frame = load()
    started = time.monotonic()
    enter(identifier)
    assert not frame.locator('#incompleteNote').is_visible()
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
            assert 'earlier submission' in page.locator('#status').inner_text()
        page.evaluate("() => {const now=Date.now(); Date.now=()=>now+121000}")
        mode='normal'
        page.get_by_role('button',name='Check status without resending').click()
        page.wait_for_function("document.querySelector('#status').textContent.includes('Only retry')")
        assert len(writes)==count+1 and frame.locator('#btnSubmit').is_enabled()
        submit('earlier submission')  # Declining the confirmation must keep the lock.
        assert len(writes)==count+1 and frame.locator('#btnSubmit').is_disabled()
        page.evaluate("() => {Date.now=()=>new Date().getTime()}")
        print('PASS lost or negative replies remain unconfirmed, no replay')
        for mode, reason in [('badrow','rejected the row format'),('unauthorized','refused access'),
                             ('protected','permission problem'),('mismatch','different month'),
                             ('duplicatewrite','possible duplicate')]:
            frame=load()
            enter(identifier+mode)
            count=len(writes)
            submit(reason)
            message=page.locator('#status').inner_text()
            assert 'private data' not in message and len(writes)==count+1
            if mode in ('badrow','unauthorized'):
                assert frame.locator('#btnSubmit').is_enabled()
                mode='normal'
                submit('confirmed the APACHE II')
                assert len(writes)==count+2
            else:
                if mode=='protected':
                    assert '12345678-1234-1234-1234-123456789abc' in message
                assert frame.locator('#btnSubmit').is_disabled()
                before=len(reads)
                for mode, text in [('duplicate','possible match'),('normal','No match'),('denied','status check failed')]:
                    page.get_by_role('button',name='Check status without resending').click()
                    page.wait_for_function("s=>document.querySelector('#status').textContent.includes(s)",arg=text)
                    assert len(writes)==count+1
                    assert frame.locator('#btnSubmit').is_disabled()
                assert len(reads)==before+3
        print('PASS explicit rejection, manual retry, private errors redacted, read-only recheck')
        mode='normal'
        frame=load()
        enter(identifier+'precision')
        check_review()
        mode='fallback'
        frame=load()
        enter(identifier+'fallback')
        frame.wait_for_function("document.querySelector('#dupIndicator').dataset.state==='none'")
        print('PASS direct failure with Google iframe fallback')
    browser.close()
    assert not errors, errors
