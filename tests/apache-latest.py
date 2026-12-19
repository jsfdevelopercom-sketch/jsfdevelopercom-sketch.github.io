"""Synthetic spreadsheet checks for both APACHE II submission paths. No live traffic."""
from pathlib import Path
from urllib.parse import urlparse,parse_qs
import json,re,shutil
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
site='https://www.silicon-doctor.com'
writes, reads, errors=[],[],[]
case='normal'
uid='TEST-STRICT'
today='2026-04-07'

def handle(route):
    req=route.request
    u=urlparse(req.url)
    if req.url.startswith(site+'/') and req.method=='GET':
        f=root/u.path.lstrip('/')
        if f.is_dir(): f=f/'index.html'
        if u.path=='/tools/apache2': f=f.with_suffix('.html')
        if f==root/'index.html':
            source=re.sub(r"const ONLINE_SECRET\s*=\s*'[^']+'", "const ONLINE_SECRET='dummy'", f.read_text())
            return route.fulfill(content_type='text/html',body=source)
        return route.fulfill(path=f) if f.is_file() else route.fulfill(status=404)
    if u.hostname!='script.google.com':
        return route.fulfill(content_type='text/html',body='')
    def respond(data):
        return route.fulfill(json=data,headers={'Access-Control-Allow-Origin':'*'})
    if req.method=='POST':
        data=json.loads(req.post_data)
        assert data['auth']=='dummy'
        writes.append(data['sheetRow'])
        return respond({'ok':True})
    q=parse_qs(u.query)
    assert q['auth']==['dummy'] and req.method=='GET'
    month=q['month'][0]
    if q.get('action')==['check']:
        reads.append('check')
        return respond(dict(ok=True,month=month,duplicate=case=='older',rows=[5] if case=='older' else []))
    assert q['tag']==['LIST']
    offset=int(q['offset'][0])
    limit=int(q['limit'][0])
    reads.append((offset,limit))
    total={'empty':0,'single':1,'pair':2}.get(case,8)
    if case=='changed' and offset:total+=1
    items=[]
    for i in range(offset,min(total,offset+limit)):
        match=(i=={'single':0,'pair':0,'second':6,'last':7,'older':3}.get(case))
        items.append(dict(rowNumber=i+2,uhid=' '+uid.lower()+' ' if match else 'OTHER-'+str(i),
            admissionDate='7/4/2026',apacheScore=99,dx='Different fields are irrelevant'))
    if offset and case=='missing':items.pop()
    if offset and case=='wrong-number':items[0]['rowNumber']=23
    if offset and case=='no-id':del items[1]['uhid']
    return respond(dict(ok=case!='denied',month='2001-01' if case=='wrong-month' else month,
        total=total,returned=len(items),offset=offset,patients=items))

def populate(frame):
    frame.evaluate("""([uid,day])=>{
        const fields={patientName:'TEST',uhid:uid,admitDate:day,age:60,gcs:15,diagnosis:'Test',
          sex:'Male',tempF:98.6,map:80,hr:80,rr:16,na:140,k:4,ph:7.4,pao2:90,cr:1,wbc:8,hct:40};
        for(const [key,value] of Object.entries(fields)){
          const input=document.getElementById(key); input.value=value;
          input.dispatchEvent(new Event('input',{bubbles:true}));
        }
        document.querySelector('input[name=mortality][value=N]').click();
        document.querySelector('[data-calculator-step="3"]').click();
        runComputeAndUI();
    }""",[uid,today])
    frame.wait_for_function("!document.getElementById('btnSubmit').disabled")

def tap(frame):
    frame.evaluate("""()=>{for(let i=0;i<10;i++)document.getElementById('btnSubmit').click()}""")

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    p=browser.new_page(service_workers='block',viewport={'width':390,'height':844},is_mobile=True)
    p.set_default_timeout(10000)
    p.route('**/*',handle)
    p.on('pageerror',lambda err:errors.append(err.name))
    p.on('dialog',lambda dialog:dialog.accept())
    p.goto(site+'/tools/apache2')
    p.wait_for_selector('#entry.ready')
    frame=p.locator('#entry').element_handle().content_frame()
    populate(frame)
    frame.wait_for_function("document.getElementById('dupIndicator').dataset.state==='none'")
    for case in ['second','last','single','pair','older','missing','changed','wrong-month','wrong-number','no-id','denied']:
        reads.clear()
        tap(frame)
        p.wait_for_function("document.querySelector('#status').textContent.includes('No entry sent')")
        msg=p.locator('#status').inner_text()
        assert not writes and reads.count('check')==1, (case,reads)
        if case in ['last','second','single','pair','older']:
            assert 'Already recorded' in msg,case
        else:assert 'Could not verify' in msg,case
        if case in ['second','last']:assert (6,2) in reads
        if case=='second':
            p.screenshot(path=root/'target'/'last-two-blocked.png')
    print('PASS stale preview, newest, second-newest, 1/2-row months, older admission and six unverified cases blocked')
    case='empty'
    tap(frame)
    p.wait_for_function("document.querySelector('#status').dataset.saved==='true'")
    assert len(writes)==1
    p.goto(site+'/?panel=form')
    p.evaluate("setMainTab('form')")
    uid='TEST-HOME'
    populate(p)
    case='second'
    reads.clear()
    tap(p)
    p.wait_for_function("!admissionSending && !document.getElementById('btnSubmit').disabled")
    assert (6,2) in reads and len(writes)==1,reads
    case='normal'
    tap(p)
    p.wait_for_function("!admissionSending && !document.getElementById('btnSubmit').disabled")
    assert len(writes)==2
    tap(p)
    p.wait_for_function("!admissionSending && !document.getElementById('btnSubmit').disabled")
    assert len(writes)==2 and not errors,errors
    print('PASS empty sheet, rapid 10 taps, home form checks both rows and blocks replay')
    browser.close()
