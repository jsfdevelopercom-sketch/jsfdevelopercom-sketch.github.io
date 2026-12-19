"""Chromium responsive and record checks. Intercept all traffic, including Sheet reads."""
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
import base64, os, re, shutil, subprocess
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

key,iv=os.urandom(32),os.urandom(12)
grant=base64.urlsafe_b64encode(key).decode().rstrip('=')
envelope=base64.b64encode(iv+AESGCM(key).encrypt(iv,b'example-key',b'apache-records-v1')).decode()

root = Path(__file__).resolve().parents[1]
out = root/'target'/'apache-layout'
out.mkdir(parents=True,exist_ok=True)
host='www.silicon-doctor.com'
reads=[]
errors=[]
stale=False
def handle(route):
    req=route.request
    url=urlparse(req.url)
    if req.method!='GET':
        errors.append('Unexpected write')
        return route.abort()
    if url.hostname==host:
        f=root/url.path.lstrip('/')
        if url.path=='/tools/apache2': f=f.with_suffix('.html')
        if f.name=='access-envelope.js':
            return route.fulfill(content_type='text/javascript',body=f"const apacheEnvelope='{envelope}';")
        if f.is_dir():f=f/'index.html'
        return route.fulfill(path=f) if f.is_file() else route.fulfill(status=404)
    if url.hostname=='script.google.com':
        q=parse_qs(url.query)
        if q.get('tag')!=['LIST'] or q.get('auth')!=['example-key']:
            errors.append('Unapproved lookup')
            return route.abort()
        offset=int(q['offset'][0])
        limit=int(q['limit'][0])
        month=q['month'][0]
        reads.append((offset,limit))
        patients=[]
        for i in range(offset,min(offset+limit,205)):
            patients.append(dict(rowNumber=i+2,uhid='TEST-'+str(1000+i),name='Example '+str(i+1),
                admissionDate=str(1+i%15).zfill(2)+'/02/2026',age=str(41+i%14),sex='Female' if i%2 else 'Male',
                dx=('Synthetic example' if i!=203 else 'Δοκιμή ασθενούς'),apacheScore='7' if stale else '6',mortalityPct='8.0',mortalityYN='N'))
        return route.fulfill(json=dict(ok=True,month=month,offset=offset,total=205,patients=patients,returned=len(patients)),headers={'Access-Control-Allow-Origin':'*'})
    return route.fulfill(content_type='text/html',body='')

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(service_workers='block',viewport={'width':1440,'height':960})
    page.on('pageerror',lambda e:errors.append(e.name))
    page.route('**/*',handle)
    page.goto('https://'+host+'/tools/apache2')
    page.wait_for_selector('iframe.ready')
    frame=page.locator('#entry').element_handle().content_frame()
    def snap(name):
        page.wait_for_timeout(150)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),name
        if page.locator('#entry').is_visible():
            assert frame.evaluate('document.documentElement.scrollWidth <= innerWidth'),name
            assert frame.evaluate("""Array.from(document.querySelectorAll('input,select')).every(e=>!e.offsetWidth||e.getBoundingClientRect().right<=innerWidth)"""),name
        page.screenshot(path=out/(str(name)+'.png'))
    for w,h in [(1920,1080),(1440,960),(1366,768),(1280,800),(1060,810),(912,1368),(768,915),(700,768),(390,844),(344,882),(320,780),(882,344)]:
        page.set_viewport_size({'width':w,'height':h})
        snap(w)
        assert frame.locator('#panelForm').get_attribute('data-view')==('all' if w>=700 else 'guided')
    page.set_viewport_size({'width':344,'height':882})
    frame.fill('#patientName','Synthetic draft')
    for i in [1,2,3]:
        frame.locator('[data-calculator-step="'+str(i)+'"]').click()
        snap('stage-'+str(i))
    page.set_viewport_size({'width':768,'height':915})
    assert frame.locator('#patientName').input_value()=='Synthetic draft'
    frame.locator('#guided').click()
    frame.locator('[data-calculator-step="0"]').click()
    frame.locator('#all').click()
    assert frame.locator('#btnSubmit').is_visible()
    assert not reads
    print('PASS 12 layouts, fold transition with draft, guided steps, desktop toggle')
    page.locator('#recordsLink').click()
    page.wait_for_selector('#choose')
    assert not reads and not page.locator('#access').count()
    page.set_input_files('#setupFile',dict(name='wrong.html',mimeType='text/html',buffer=b'irrelevant'))
    page.wait_for_function("document.querySelector('#recordStatus').textContent.includes('private')")
    assert not reads
    page.set_input_files('#setupFile',dict(name='staff.html',mimeType='text/html',
          buffer=f'<a href="https://{host}/tools/apache2#setup={grant}">'.encode()))
    page.wait_for_function('document.querySelectorAll("#rows tr").length===205')
    assert reads==[(0,200),(200,200)]
    page.fill('#month','2026-02')
    page.wait_for_function('document.querySelectorAll("#rows tr").length===205')
    page.set_viewport_size({'width':1366,'height':830})
    snap('records')
    page.fill('#day','2026-02-10')
    assert page.locator('#rows tr').count()==14
    page.fill('#search','1204')
    assert page.locator('#rows tr').count()==1
    with page.expect_download(timeout=15000) as dl:
        page.locator('#downloadMonth').click()
    assert dl.value.suggested_filename=='APACHE-II-2026-02.pdf'
    archive=out/dl.value.suggested_filename
    dl.value.save_as(archive)
    text=subprocess.check_output(['pdftotext','-layout',str(archive),'-']).decode()
    pages=[p for p in text.split('\f') if p.strip()]
    assert len(pages)>1
    assert all('February 2026' in p and 'Diagnosis' in p and 'Page '+str(i)+' of '+str(len(pages)) in p for i,p in enumerate(pages,1))
    assert sorted(re.findall(r'TEST-\d{4}',text))==['TEST-'+str(i) for i in range(1000,1205)]
    assert len(reads)==4
    print('PASS PDF contains all 205 synthetic rows despite active filters, repeated headers and page numbers')
    page.locator('#reset').click()
    page.set_viewport_size({'width':344,'height':882})
    page.locator('#rows input').first.check()
    snap('mobile-records')
    stale=True
    page.locator('#remove').click()
    page.wait_for_function('document.querySelector("#warningText").textContent.includes("Unable")')
    assert page.locator('#confirm').is_disabled()
    page.locator('#cancel').click()
    stale=False
    page.locator('#remove').click()
    page.wait_for_function('!document.querySelector("#confirm").disabled')
    snap('warning')
    page.locator('#confirm').click()
    assert 'restricted' in page.locator('#warningText').inner_text()
    page.locator('#cancel').click()
    page.locator('.return').click()
    page.locator('#recordsLink').click()
    page.wait_for_function('document.querySelectorAll("#rows tr").length===205')
    assert page.locator('#listing').is_visible()
    page.locator('#lock').click()
    page.wait_for_selector('#choose')
    assert page.locator('#rows tr').count()==0
    page.locator('.return').click()
    page.wait_for_selector('iframe.ready')
    assert frame.locator('#patientName').input_value()=='Synthetic draft'
    page.locator('#recordsLink').click()
    page.wait_for_selector('#choose')
    page.goto('about:blank')
    page.goto('https://'+host+'/tools/apache2#setup='+grant)
    page.wait_for_function('document.querySelectorAll("#rows tr").length===205')
    assert grant not in page.url
    page.reload()
    page.wait_for_function('document.querySelectorAll("#rows tr").length===205')
    assert not errors, errors
    print('PASS month pagination, date and text filters, stale row protection, warning, cancel, lock, draft preservation')
    browser.close()
