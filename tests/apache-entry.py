"""Run with Python Playwright and Chromium. No real row may leave this test.
--lookup permits only a read-only synthetic UHID lookup against Apps Script.
"""
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import json, sys, uuid, time, shutil
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HOST = 'www.silicon-doctor.com'
URL = 'https://' + HOST + '/tools/apache2'
lookup = '--lookup' in sys.argv
mode = 'normal'
writes, reads, errors = [], [], []
row_reads, latest_reads = [], []
recovery = {'verified','late','inline','wrong_month','wrong_number','partial',
            'noaccess','wrong_field','manual','unreadable','old_duplicate','same_after_reload'}
def saved_record():
    row=list(writes[-1][1])
    if mode=='wrong_field':
        row[changed] = 'different' if changed not in [2,6,7] else row[changed]+1
    return dict(rowNumber=11,uhid=row[0],name=row[1],age=str(row[2]),sex=row[3],dx=row[4],
                admissionDate='/'.join(row[5].split('-')[::-1]),apacheScore=str(row[6]),
                mortalityPct=str(row[7])+'.0',mortalityYN=row[8])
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
        if mode == 'unreadable':
            return route.fulfill(body='not json',headers={'Access-Control-Allow-Origin':'*'})
        if mode == 'lost' or mode in recovery:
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
        if u.path == '/tools/apache2':
            path = path.with_suffix('.html')
        if path.is_dir():
            path = path / 'index.html'
        if path.is_file():
            return route.fulfill(path=path)
        return route.fulfill(status=404)
    if u.hostname == 'script.google.com':
        q = parse_qs(u.query)
        if q.get('tag') == ['LIST']:
            if q.get('limit')==['2']:
                offset=int(q['offset'][0])
                latest_reads.append(offset)
                total=10
                patients=[dict(rowNumber=i+2,uhid='OTHER-'+str(i),admissionDate='1/1/2020')
                          for i in range(offset,min(offset+2,total))]
                if mode=='old_duplicate' and offset==8:
                    patients[1]['uhid']=reads[-1]
                if mode in ('same_after_reload','verified') and offset==8 and writes and writes[-1][1][0]==reads[-1]:
                    patients[1]=saved_record()
                reply=dict(ok=True,month=q['month'][0],offset=offset,total=total,returned=len(patients),patients=patients)
                return route.fulfill(json=reply,headers={'Access-Control-Allow-Origin':'*'})
            if (lookup or mode not in recovery or not writes or q.get('limit')!=['1'] or
                    q.get('offset')!=['9'] or q.get('month')!=[writes[-1][0]]):
                errors.append('unexpected list read')
                return route.abort()
            row_reads.append(mode)
            record=saved_record()
            if mode=='wrong_number': record['rowNumber']=12
            reply=dict(ok=True,month=writes[-1][0],offset=9,patients=[record])
            if mode=='wrong_month': reply['month']='2000-01'
            if mode=='noaccess': reply['ok']=False
            return route.fulfill(json=reply,headers={'Access-Control-Allow-Origin':'*'})
        if 'name' in q or 'patientName' in q or q.get('action') != ['check'] or not q.get('uhid',[''])[0].startswith('ZZTEST-'):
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
        if mode=='old_duplicate':
            reply.update(duplicate=True,rows=[11],matches=1)
        if mode in recovery and writes and writes[-1][1][0]==reads[-1]:
            if mode!='late' or reads.count(reads[-1])>=4:
                reply.update(duplicate=True,rows=[11],matches=1)
                if mode=='inline': reply['rows']=[saved_record()]
                if mode in ('partial','manual','same_after_reload'):
                    reply['rows']=[{'uhid':reads[-1],'name':'SYNTHETIC TEST'}]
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

    for key, invalid, valid in [('age','-1','0'),('age','121','17'),('age','1.5','50'),('gcs','16','15'),('gcs','14.5','15'),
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
    page = browser.new_page(service_workers='block',viewport={'width':390,'height':844},is_mobile=True)
    page.route('**/*',handle)
    page.on('pageerror',lambda e:errors.append(e.name))
    page.on('dialog',lambda d:d.accept() if mode=='old_duplicate' else d.dismiss())
    frame = load()
    started = time.monotonic()
    enter(identifier)
    assert not frame.locator('#incompleteNote').is_visible()
    submit('confirmed the APACHE II')
    assert len(writes)==1 and len(reads)==2 and writes[0][1][0]==identifier
    assert latest_reads==[0,8]
    assert len(writes[0][1]) == 9 and writes[0][1][6] == 2 and writes[0][1][8]=='N'
    print('PASS blur + double submit, preview + fresh check + two latest records, one simulated 9-column write, receipt', round(time.monotonic()-started,2),'s')
    if not lookup:
        frame=load()
        enter(identifier)
        submit('Already submitted')
        assert len(writes)==1
        frame=load()
        mode='duplicate'
        before=len(reads)
        frame.locator('#uhid').fill(identifier+'alone')
        frame.wait_for_function("document.querySelector('#dupIndicator').dataset.state==='duplicate'")
        assert len(reads)==before+1 and not frame.locator('#patientName').input_value()
        frame.locator('#patientName').fill('SYNTHETIC TEST')
        assert len(reads)==before+1
        frame.locator('#uhid').fill('')
        assert not frame.locator('#dupIndicator').is_visible()
        print('PASS automatic UHID-only check without name or blur, no repeat on focus change')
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
        for mode in ['verified','late','inline','unreadable','manual']:
            frame=load()
            uid=identifier+mode
            enter(uid)
            count=len(writes)
            start=len(row_reads)
            if mode=='manual':
                submit('possible match')
                mode='verified'
                page.get_by_role('button',name='Check status without resending').click()
                page.wait_for_function("document.querySelector('#status').dataset.saved==='true'")
            else:
                submit('All nine APACHE II fields verified')
            assert page.locator('#status').get_attribute('data-saved')=='true'
            assert len(row_reads)==start+(mode!='inline')
            assert len(writes)==count+1 and frame.locator('#btnSubmit').is_disabled()
            mode='normal'
            frame=load()
            enter(uid)
            submit('Already submitted')
            assert len(writes)==count+1
        print('PASS lost/invalid replies, delayed visibility, exact inline and numbered records, manual recovery and durable receipt')
        mode='same_after_reload'
        frame=load()
        uid=identifier+mode
        enter(uid)
        count=len(writes)
        submit('possible match')
        frame=load()
        mode='verified'
        enter(uid)
        submit('All nine APACHE II fields verified')
        assert len(writes)==count+1
        print('PASS re-entered pending admission verified before duplicate prompt, no replay')
        cases=[('wrong_field',field) for field in range(9)]
        cases.extend((case,None) for case in ['wrong_month','wrong_number','partial','noaccess','old_duplicate'])
        for mode,changed in cases:
            frame=load()
            enter(identifier+str(len(writes)))
            count=len(writes)
            submit('has not confirmed')
            assert page.locator('#status').get_attribute('data-saved')=='false'
            assert len(writes)==count+1 and frame.locator('#btnSubmit').is_disabled()
        assert row_reads.count('wrong_field')==9
        print('PASS each of nine fields mismatched independently, partial match, denied read, wrong month and wrong row')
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
