#!/usr/bin/env node
'use strict';
// Exercises the real host CSS/JS on two loopback origins. The child is only
// a static surface; actual clinical embedding is also checked in backend CI.
const {spawn}=require('node:child_process');
const http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const assert=(ok,m)=>{if(!ok)throw Error(m)};
(async()=>{
 const browser=process.argv[2];assert(browser,'Pass Chrome executable');
 const out='target/host-layout';await fs.mkdir(out,{recursive:true});
 const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
 const childServer=http.createServer((q,r)=>{r.setHeader('Content-Type','text/html');r.end('<!doctype html><meta name="viewport" content="width=device-width"><style>html,body{margin:0;background:#121d28;color:#fff}</style><p>Isolated host layout surface</p>')});
 const childOrigin=await listen(childServer);
 const source=(await fs.readFile('index.html','utf8')).replaceAll('https://p01--web-preview--mc8f4fqj6c2m.code.run',childOrigin);
 const releaseScript=(await fs.readFile('client-release.js','utf8')).replaceAll('https://p01--web-preview--mc8f4fqj6c2m.code.run',childOrigin);
 let publishNewHtml=false;
 let currentRelease=JSON.parse(await fs.readFile('ui-release.json','utf8')).release;
 const server=http.createServer(async(q,r)=>{
  if(q.url.startsWith('/client-release.js')){r.setHeader('Content-Type','text/javascript');r.end(releaseScript);return}
  if(q.url.startsWith('/ui-release.json')){r.setHeader('Content-Type','application/json');r.end(JSON.stringify({release:currentRelease}));return}
  const asset=q.url.split('?')[0];
  if(['/host-workspace.css','/host-workspace.js','/tool-addresses.js','/tools/apache-2/delivery.js','/tools/apache-2/delivery-client.js'].includes(asset)){r.setHeader('Content-Type',asset.endsWith('.css')?'text/css':'text/javascript');r.end(await fs.readFile('.'+asset));return}
  r.setHeader('Content-Type','text/html');r.end(publishNewHtml?source.replace(/(<meta[^>]*name="silicondoctor-ui-release"[^>]*content=")[^"]*(")|(<meta[^>]*content=")[^"]*("[^>]*name="silicondoctor-ui-release")/g,(m,a,b,c,d)=>(a||c)+currentRelease+(b||d)):source)
 });
 const base=await listen(server);
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'sd-layout-'));
 const child=spawn(browser,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--hide-scrollbars','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
 let socket,log='';child.stderr.on('data',x=>{log=(log+x).slice(-3000)});
 const receipt=[];
 try{
  let port;const launchDeadline=Date.now()+90000;
  while(Date.now()<launchDeadline){
   try{port=Number((await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break}
   catch{const announced=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);if(announced){port=Number(announced[1]);break}assert(child.exitCode===null,'Chrome exited before startup: '+log);await pause(100)}
  }
  assert(port,'Chrome did not start within the bounded startup deadline: '+log);
  let pages;const discoveryDeadline=Date.now()+30000;
  while(Date.now()<discoveryDeadline){try{const r=await fetch('http://127.0.0.1:'+port+'/json/list');if(r.ok){pages=await r.json();break}}catch{}assert(child.exitCode===null,'Chrome exited during discovery: '+log);await pause(100)}
  assert(pages,'Chrome debugger discovery did not become available');
  const page=pages.find(p=>p.type==='page');assert(page,'Chrome has no test page');
  socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})});
  let id=0;const pending=new Map(),contexts=new Map(),uncaught=[];
  socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')uncaught.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);if(m.method==='Runtime.executionContextCreated'&&m.params.context.auxData?.isDefault)contexts.set(m.params.context.auxData.frameId,m.params.context.id);if(m.method==='Runtime.executionContextsCleared')contexts.clear();const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}});
  const call=(method,params={})=>new Promise((resolve,reject)=>{const k=++id;pending.set(k,{resolve,reject});socket.send(JSON.stringify({id:k,method,params}))});
  const evaluate=async(expression,contextId)=>{const r=await call('Runtime.evaluate',{expression,contextId,returnByValue:true,awaitPromise:true});assert(!r.exceptionDetails,'Browser evaluation: '+JSON.stringify(r.exceptionDetails));return r.result.value};
  await call('Page.enable');await call('Runtime.enable');
  const viewport=async(w,h)=>{await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await pause(200)};
  const navigate=async(url)=>{
   await call('Page.navigate',{url});let ready=false;
   for(let i=0;i<100;i++){
    await pause(100);
    try{if(await evaluate('document.readyState==="complete" && !!document.querySelector("#mainTabAiDoc")')){ready=true;break}}
    catch(error){if(!/navigated or closed|Execution context was destroyed|Cannot find context/.test(error.message))throw error;}
   }
   assert(ready,'Host did not finish its existing version-recovery navigation');await pause(600);
  };
  const shot=async(name)=>{const r=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await fs.writeFile(path.join(out,name+'.png'),Buffer.from(r.data,'base64'))};
  const geometry=async(expression,context)=>evaluate(`(()=>{const rect=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom}};return {width:innerWidth,height:innerHeight,scroll:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth),${expression}}})()`,context);

  await call('Network.enable');await call('Network.setBlockedURLs',{urls:['https://*']});
  await viewport(369,906);await navigate(base);
  assert(!uncaught.length,"Host runtime errors: "+uncaught.join("; "));
  await evaluate('document.querySelector("#age").value="57";document.querySelector("#mainTabAiDoc").click()');await pause(600);
  for(const [w,h] of [[320,568],[369,906],[390,844],[844,390],[1280,820],[1920,1080]]){
   await viewport(w,h);await pause(300);
   const g=await geometry('header:rect(".masthead"),frame:rect("#panelAiDoc iframe"),tab:rect("#mainTabAiDoc")');
   assert(g.header.h<=46,'Host masthead oversized '+JSON.stringify(g));assert(await evaluate('(!document.querySelector(".tiny-footer")?"none":getComputedStyle(document.querySelector(".tiny-footer")).display)==="none"'),'Host footer consumes clinical viewport');
   assert(Math.abs(g.frame.w-w)<=1&&Math.abs(g.frame.b-h)<=2,'Host does not fill remaining viewport '+JSON.stringify(g));
   receipt.push({viewport:[w,h],...g});await shot('host-'+w+'x'+h);
  }
  await evaluate('setMainTab("help")');assert(await evaluate('getComputedStyle(document.querySelector("#panelHelp")).display!=="none"'),'Help tab failed');
  await evaluate('setMainTab("form")');assert(await evaluate('document.querySelector("#age").value==="57"'),'Tab switch lost calculator draft');
  await evaluate('document.querySelectorAll("[data-calculator-step]")[2].click()');
  assert(await evaluate('!document.querySelectorAll("[data-calculator-stage]")[2].hidden && document.querySelector("#age").value==="57"'),'Guided steps lost observations or identity');
  assert(await evaluate('ptsNa(140)===0 && ptsNa(180)===4 && ptsK(4)===0 && ptsK(7)===4'),'Calculator scoring smoke failed');
  await evaluate('window.hostDraftMarker="same-document"');
  const brand=await evaluate('(()=>{const r=document.querySelector(".host-brand").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...brand});await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...brand});await pause(100);
  assert(await evaluate('window.hostDraftMarker==="same-document" && document.querySelector("#age").value==="57" && CURRENT_MAIN_TAB==="aidoc"'),'Brand navigation reloaded or lost the calculator draft');

  if(process.env.AXE_PATH){
   await evaluate(await fs.readFile(process.env.AXE_PATH,'utf8'));
   for(const width of [390,1280]){
    await viewport(width,844);
    for(const tab of ['form','controls','help']){
     await evaluate(`setMainTab(${JSON.stringify(tab)})`);
     for(const stage of (tab==='form'?[0,1,2,3]:[null])){
      if(stage!==null)await evaluate(`document.querySelectorAll('[data-calculator-step]')[${stage}].click()`);
      await pause(150);
      const issues=await evaluate(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)})))`);
      assert(!issues.length,'Host accessibility '+JSON.stringify({width,tab,stage,issues}));
      receipt.push({view:'accessibility',width,tab,stage,result:'PASS'});
     }
    }
   }
  }
  await viewport(369,906);await evaluate('setMainTab("aidoc")');await pause(300);
  await evaluate('Object.defineProperty(visualViewport,"height",{configurable:true,get:()=>446});visualViewport.dispatchEvent(new Event("resize"))');await pause(300);
  const k=await geometry('frame:rect("#panelAiDoc iframe"),overlay:document.body.classList.contains("aidoc-keyboard-overlay")');
  assert(k.overlay&&Math.abs(k.frame.h-446)<=2,'Host keyboard overlay clipped');receipt.push({view:'keyboard',...k});
  currentRelease='synthetic-next-release';
  await evaluate('dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))');await pause(250);
  assert(await evaluate('!!document.querySelector("#website-release-notice button")'),'Host failed to detect a newer release');
  const tree=(await call('Page.getFrameTree')).frameTree,frame=tree.childFrames.find(x=>x.frame.url.startsWith(childOrigin));
  const context=contexts.get(frame.frame.id);assert(context,'Missing cross-origin test frame');
  await evaluate('window.resumeEvents=0;addEventListener("message",event=>{if(event.data?.type==="SILICONDOCTOR_HOST_RESUME_V1")resumeEvents++})',context);
  const originalSrc=await evaluate('document.querySelector("#panelAiDoc iframe").src');
  await evaluate(`parent.postMessage({type:'SILICONDOCTOR_IMMERSIVE_V1',immersive:true},${JSON.stringify(base)})`,context);await pause(150);
  assert(await evaluate('getComputedStyle(document.querySelector(".masthead")).display==="none"'),'Trusted child did not collapse masthead');
  await evaluate('dispatchEvent(new MessageEvent("message",{origin:"https://untrusted.invalid",data:{type:"SILICONDOCTOR_IMMERSIVE_V1",immersive:false}}))');
  assert(await evaluate('document.body.classList.contains("aidoc-immersive")'),'Untrusted message changed immersion');
  await evaluate('dispatchEvent(new Event("focus"));dispatchEvent(new Event("online"))');await pause(100);
  assert(await evaluate('window.resumeEvents>=2',context),'Host focus did not forward automatic resume');
  assert(await evaluate('document.querySelector("#panelAiDoc iframe").src')===originalSrc,'Resume replaced clinical iframe');
  await evaluate(`parent.postMessage({type:'SILICONDOCTOR_IMMERSIVE_V1',immersive:false},${JSON.stringify(base)})`,context);await pause(100);
  assert(await evaluate('getComputedStyle(document.querySelector(".masthead")).display==="none"'),'Duplicate host header returned when child revealed its navigation');
  await evaluate(`parent.postMessage({type:'SILICONDOCTOR_HOST_PANEL_V1',panel:'form'},${JSON.stringify(base)})`,context);await pause(100);
  assert(await evaluate('CURRENT_MAIN_TAB==="form" && getComputedStyle(document.querySelector(".masthead")).display!=="none"'),'Trusted Menu did not open APACHE');
  assert(await evaluate('document.querySelector("#panelAiDoc iframe").src')===originalSrc,'Opening APACHE replaced clinical iframe');
  await evaluate('setMainTab("aidoc")');
  receipt.push({view:'trusted-immersive-resume',untrustedMessage:'ignored',iframe:'preserved',focus:'forwarded'});
  await evaluate(`parent.postMessage({type:'SILICONDOCTOR_UI_STATUS_V1',busy:true,unsavedEdits:false},${JSON.stringify(base)})`,context);await pause(100);
  await evaluate('document.querySelector("#website-release-notice button").click()');
  assert(await evaluate('document.querySelector("#website-release-notice").textContent.includes("Finish the current operation")'),'Website update interrupted an active child request');
  assert(await evaluate('document.querySelector("#age").value==="57"'),'Release detection lost calculator draft');
  receipt.push({view:'release-coherence',newReleaseDetected:true,busyUpdateBlocked:true,calculatorDraft:'preserved'});
  assert(await evaluate('getComputedStyle(document.querySelector("#website-release-notice")).position!=="fixed"'),'Update must be inside Menu, not a fixed overlay');
  await evaluate(`parent.postMessage({type:'SILICONDOCTOR_UI_STATUS_V1',busy:false,unsavedEdits:true},${JSON.stringify(base)})`,context);await pause(100);
  await evaluate('document.querySelector("#website-release-notice button").click()');
  assert(await evaluate('document.querySelector("#website-release-notice").textContent.includes("save edits")'),'Unsaved edits were not protected');
  await evaluate(`parent.postMessage({type:'SILICONDOCTOR_UI_STATUS_V1',busy:false,unsavedEdits:false},${JSON.stringify(base)})`,context);await pause(100);
  publishNewHtml=true;
  await evaluate('setTimeout(()=>document.querySelector("#website-release-notice button").click(),0)');await pause(900);
  assert(await evaluate(`document.querySelector('meta[name="silicondoctor-ui-release"]').content==="synthetic-next-release"`),'Update did not load new HTML');
  assert(await evaluate('!document.querySelector("#website-release-notice")'),'Update notice survived successful update');
  receipt.push({view:'update-applied',noOverlay:true,noRepeatNotice:true,unsavedEditsProtected:true});
  await fs.writeFile(path.join(out,'host-layout.json'),JSON.stringify({status:'PASS',checks:receipt},null,2)+'\n');
  console.log(JSON.stringify({status:'PASS',viewports:receipt.length,calculatorDraft:'preserved',calculatorScoring:'PASS'}));
 }finally{socket?.close();child.kill('SIGTERM');await pause(300);if(child.exitCode===null)child.kill('SIGKILL');await fs.rm(profile,{recursive:true,force:true});server.close();childServer.close()}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
