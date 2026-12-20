"""Check all public paths and exercise representative navigations in Chromium."""
import json
import html
import re
import shutil
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
site = 'https://www.silicon-doctor.com'
clinical = 'https://p01--web-preview--mc8f4fqj6c2m.code.run'
pairs = [json.loads(line.strip().rstrip(',')) for line in (root/'tool-addresses.js').read_text().splitlines() if line.startswith('  [')]
paths = dict(pairs)
entries = json.loads((root/'tool-pages.json').read_text())
assert len(pairs)==len(paths)==len(set(paths.values()))==len(entries)+6
for entry in entries:
    old=entry['path']
    path=paths[old]
    assert re.fullmatch('/tools/[a-z0-9]+',path),path
    assert (root/old[1:]/'index.html').is_file()
    file=root/(path[1:]+'.html') if path!=old else root/path[1:]/'index.html'
    assert file.is_file() and entry['name'] in html.unescape(file.read_text()),file

def handle(route):
    req=route.request
    if req.method!='GET':
        return route.abort()
    if req.url.startswith(clinical+'/'):
        return route.fulfill(content_type='text/html',body='<body>Test tool</body>')
    if not req.url.startswith(site+'/'):
        return route.abort()
    path=root/urlparse(req.url).path.lstrip('/')
    if path.is_dir():
        path=path/'index.html'
    elif not path.suffix:
        path=path.with_suffix('.html')
    if not path.is_file():
        return route.fulfill(status=404)
    return route.fulfill(path=path)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page()
    page.route('**/*',handle)
    errors=[]
    page.on('pageerror',lambda e:errors.append(e.name))
    for path, expected in [('/tools/sofa2','sofa-2'),('/tools/sofa-2/','sofa-2'),
                            ('/tools/saps2','saps-ii'),('/tools/qsofa/','qsofa'),
                            ('/tools/mocageriatrics','moca-782'),('/tools/curb65','curb-65')]:
        page.goto(site+path)
        frame=page.wait_for_selector('#tool-page iframe')
        assert frame.get_attribute('src')==clinical+'/tools/'+expected
        assert page.url==site+paths['/tools/'+expected]
    def child_message(frame,path):
        frame.evaluate("""path=>parent.postMessage({type:'SILICONDOCTOR_TOOL_ROUTE_V1',path},'https://www.silicon-doctor.com')""",path)
    page.evaluate("localStorage.setItem('workspace-sentinel','keep')")
    for address in ['/tools','/tools/','/tools/index.html']:
        page.goto(site+address)
        page.wait_for_url(site+'/tools')
        panel=page.locator('#panelAiDoc iframe')
        assert panel.get_attribute('src')==clinical+'/tools'
        assert panel.is_visible()
        page.reload()
        page.wait_for_url(site+'/tools')
        assert panel.get_attribute('src')==clinical+'/tools'
        assert page.evaluate("localStorage.getItem('workspace-sentinel')")=='keep'
        page.locator('[data-clinical-route="/home"]').evaluate('button=>button.click()')
        assert page.url==site+'/' and panel.get_attribute('src')==clinical+'/home'
        page.locator('[data-clinical-route="/tools"]').evaluate('button=>button.click()')
        assert panel.get_attribute('src')==clinical+'/tools'
    for container,selector in [('/tools/scorers/','#tool-page iframe'),('/tools/','#panelAiDoc iframe'),('/','#panelAiDoc iframe')]:
        page.goto(site+container)
        frame=page.wait_for_selector(selector).content_frame()
        child_message(frame,'/tools/sofa-2')
        page.wait_for_url(site+'/tools/sofa2')
        child_message(frame,'/tools/no-such-tool')
        page.evaluate("""()=>window.postMessage({type:'SILICONDOCTOR_TOOL_ROUTE_V1',path:'/tools/apache-ii'},'*')""")
        page.wait_for_timeout(80)
        assert page.url==site+'/tools/sofa2'
        child_message(frame,'/tools/apache-ii')
        page.wait_for_url(site+'/tools/apache2')
    page.goto(site+'/tools/apache-icu/')
    page.wait_for_url(site+'/tools/apacheicu')
    assert page.locator('nav a').evaluate_all('links=>links.map(a=>a.pathname+a.search)')==['/tools/apache2','/tools/apache3','/tools/apache4']
    for n in [3,4]:
        page.goto(site+'/tools/apache-'+str(n)+'/')
        page.wait_for_url(site+'/tools/apache'+str(n))
        assert page.locator('iframe').get_attribute('src').endswith('?version='+str(n))
    page.goto(site+'/tools/apache-2/?v=sheet-form-7')
    page.wait_for_selector('iframe.ready')
    assert page.url==site+'/tools/apache2'
    page.reload()
    page.wait_for_selector('iframe.ready')
    assert page.url==site+'/tools/apache2'
    page.click('#recordsLink')
    page.click('.return')
    page.wait_for_url(site+'/tools/apache2')
    assert not errors,errors
    browser.close()
print('PASS',len(entries),'unique tool names, direct links, old bookmarks, reload and trusted iframe navigation')
