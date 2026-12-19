/* Open the full month on a provisioned browser. Discard rows when leaving
 * Records or after inactivity. The Workspace editor checks deletion separately. */
function initRecords(app, list, sending) {
  const el=id=>document.getElementById(id);
  const panel=el('records');
  const monthNow=app.istMonthYYYYMM();
  panel.innerHTML=`
    <div class="recordHeading">
      <div><button class="return">${icon('back')} Assessment</button>
        <h1>Sheet records</h1><p class="muted">APACHE II · Google Sheets</p></div>
      <button class="soft" id="lock" hidden>Forget browser</button>
    </div>
    <section class="tile" id="setup" hidden>
      <div class="section-head"><i>${icon('sheet')}</i><h2>Enable this browser</h2></div>
      <p class="muted">Select your private staff setup file once on this device. Keep the file and this browser private.</p>
      <input id="setupFile" type="file" accept=".html,text/html" hidden>
      <button id="choose" class="primary">Choose setup file ${icon('arrow')}</button>
    </section>
    <div id="listing" hidden>
      <section class="tile filters" aria-label="Record filters">
        <div><label for="month">Sheet month</label><input id="month" type="month" value="${monthNow}" required></div>
        <div><label for="day">Admission date</label><input id="day" type="date"></div>
        <div class="search"><label for="search">Find a record</label><input id="search" autocomplete="off" type="search" placeholder="Name, UHID or diagnosis"></div>
        <button class="soft" id="reset">Clear filters</button>
        <button class="primary" id="reload">${icon('refresh')} Refresh</button>
      </section>
      <section class="tile ledger">
        <div class="ledgerTitle"><div><h2 id="period"></h2><p class="muted" id="quantity" aria-live="polite"></p></div>
          <div class="recordActions">
            <button id="downloadMonth" class="primary" disabled>${icon('download')} Full month PDF</button>
            <button class="danger" disabled id="remove">${icon('trash')} Delete selected</button>
          </div>
        </div>
        <div id="tableWrap" tabindex="0" role="region" aria-label="Monthly records, scroll for all columns">
        <table><thead><tr><th scope="col">Select</th><th scope="col">Patient / UHID</th><th scope="col">Admitted</th>
        <th scope="col">Age</th><th scope="col">Sex</th><th scope="col">Diagnosis</th><th scope="col">Score</th>
        <th scope="col">Est. mortality</th><th scope="col">Mortality</th></tr></thead><tbody id="rows"></tbody></table>
        </div>
      </section>
    </div>
    <p id="recordStatus" role="status"></p>
    <dialog id="warning" aria-labelledby="deleteTitle">
      <h2 id="deleteTitle">Delete this entry?</h2>
      <p id="chosen"></p><p class="alert">Deleting removes the entire row from the hospital sheet. Verify the UHID and date. This cannot be undone from this page.</p>
      <label for="editor">Hospital Google Apps Script editor URL</label>
      <input type="url" id="editor" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">
      <p>Use the restricted records editor provided by your administrator. You’ll sign in to Google and confirm the row there.</p>
      <p id="warningText" role="status"></p>
      <div class="dialogButtons"><button class="soft" id="cancel">Cancel</button>
      <button id="confirm" class="danger" disabled>Verify &amp; continue ${icon('arrow')}</button></div>
    </dialog>`;
  const download=el('downloadMonth');
  let loadedPeriod='';
  let key='', all=[], selected, epoch=0, idle, returning=false;
  const month=el('month'), day=el('day'), search=el('search'), warning=el('warning');
  const status=msg=>{el('recordStatus').textContent=msg;};
  const value=x=>String(x??'').trim();
  const iso=d=>value(d).replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,(_,a,b,c)=>c+'-'+b.padStart(2,'0')+'-'+a.padStart(2,'0'));
  function forgetSelection() {
    selected=null;
    el('remove').disabled=true;
    el('chosen').textContent='';
    el('warningText').textContent='';
    warning.close();
  }
  function lock() {
    clearTimeout(idle);
    epoch++; key=''; all=[]; returning=false; forgetSelection();
    el('rows').replaceChildren();
    search.value=day.value=el('editor').value='';
    el('listing').hidden=el('lock').hidden=true;
    el('setup').hidden=true;
    download.disabled=true;
    loadedPeriod='';
    el('period').textContent=el('quantity').textContent='';
    el('reload').disabled=false;
    status('');
  }
  function resetIdle() {
    clearTimeout(idle);
    if(key) idle=setTimeout(()=>{lock();location.hash='assessment';},300000);
  }
  for(const event of ['pointerdown','keydown','scroll'])panel.addEventListener(event,resetIdle,true);
  window.addEventListener('pagehide',lock);
  function route() {
    const open=location.hash==='#records';
    if (open && sending()) {history.replaceState(null,'',location.pathname+location.search);return;}
    if(!open){
      lock();
      if(location.hash==='#assessment')history.replaceState(history.state,'',location.pathname);
    }
    document.body.classList.toggle('records-open',open);
    panel.hidden=!open;
    if(open)openRecords();
  }
  panel.querySelector('.return').onclick=()=>{location.hash='assessment';};
  window.addEventListener('hashchange',route);
  async function openRecords(grant=setupGrant) {
    setupGrant=undefined;
    lock();
    const ticket=epoch;
    status('Opening records…');
    try {
      const secret=await staffAccess.unlock(grant);
      if(ticket!==epoch || panel.hidden)return;
      if(!secret){el('setup').hidden=false;status('');return;}
      key=secret;
      el('listing').hidden=el('lock').hidden=false;
      await load();
    }catch{
      if(ticket!==epoch)return;
      el('setup').hidden=false;
      status('Could not enable records. Check the staff setup file and browser storage.');
    }
  }
  el('choose').onclick=()=>el('setupFile').click();
  el('setupFile').onchange=async event=>{
    const file=event.target.files[0], ticket=epoch;
    event.target.value='';
    if(!file)return;
    try {
      if(file.size>16384)throw Error('size');
      const grant=/https:\/\/www\.silicon-doctor\.com\/tools\/apache2#setup=([a-zA-Z0-9_-]{43})"/.exec(await file.text())?.[1];
      if(!grant)throw Error('file');
      if(ticket===epoch)openRecords(grant);
    }catch{if(ticket===epoch)status('Choose the private APACHE II staff setup file.');}
  };
  el('lock').onclick=async()=>{
    lock();
    try {
      await staffAccess.forget();
      el('setup').hidden=false;
      status('Staff access removed from this browser.');
    }catch{status('Could not remove access. Clear this site’s browser data.');}
  };
  window.addEventListener('pageshow',event=>{if(event.persisted)route();});
  function render() {
    forgetSelection();
    const term=search.value.trim().toLocaleLowerCase();
    const shown=all.filter(({row})=>(!day.value||iso(row.admitDate)===day.value)&&
      (!term||[row.uhid,row.name,row.diagnosis].some(v=>value(v).toLocaleLowerCase().includes(term))));
    el('quantity').textContent=all.length?shown.length+' of '+all.length+' records':'No records in this month';
    const body=el('rows');body.replaceChildren();
    for(const entry of shown){
      const {row,n}=entry;
      const tr=body.insertRow();
      const radio=document.createElement('input');
      radio.type='radio';radio.name='record';radio.setAttribute('aria-label','Select sheet row '+n);
      radio.onchange=()=>{selected=entry;el('remove').disabled=false;};
      tr.onclick=e=>{if(e.target!==radio&& !getSelection().toString())radio.click();};
      tr.insertCell().append(radio);
      const name=tr.insertCell(), sub=document.createElement('small');
      name.textContent=value(row.name); sub.textContent=value(row.uhid);name.append(sub);
      const pct=value(row.predictedMortality);
      const cells=[iso(row.admitDate),row.age,row.sex,row.diagnosis,row.apache,pct&&!pct.endsWith('%')?pct+'%':pct,row.mortalityYN];
      for(const v of cells)tr.insertCell().textContent=value(v)||'—';
    }
    if(!shown.length){
      const cell=body.insertRow().insertCell();cell.colSpan=9;
      cell.textContent=all.length?'No records match the filters.':'No entries in this sheet.';
    }
  }
  function decode(reply,period,offset) {
    if(reply?.ok!==true||reply.error||reply.success===false||reply.month!==period||
       reply.offset!==offset||!Array.isArray(reply.patients)||!Number.isSafeInteger(reply.total)||
       reply.total<0||reply.returned!==reply.patients.length)throw Error('list');
    return reply.patients.map(raw=>{
      const [row]=app.normalizeEntriesFromListResponse({patients:[raw]});
      if(!row||!Number.isSafeInteger(raw.rowNumber)||raw.rowNumber<2)throw Error('row');
      return {row,n:raw.rowNumber};
    });
  }
  async function load() {
    const ticket=++epoch, period=month.value;
    download.disabled=true;loadedPeriod='';
    forgetSelection();all=[];el('rows').replaceChildren();el('quantity').textContent='';
    el('period').textContent='';
    el('reload').disabled=false;
    if(!key || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)){
      status('Select a valid sheet month.');return;
    }
    resetIdle();
    el('period').textContent=new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(period+'-01T00:00:00Z'));
    status('Reading the monthly sheet…');
    el('reload').disabled=true;
    try{
      const records=[], seen=new Set();
      let total;
      do {
        const offset=records.length;
        const response=await list(period,offset,200,key);
        if(ticket!==epoch)return;
        const chunk=decode(response,period,offset);
        if(total===undefined)total=response.total;
        if(response.total!==total || (!chunk.length&&offset<total)||chunk.length+offset>total)throw Error('changed');
        for(const entry of chunk){
          if(seen.has(entry.n))throw Error('changed');
          seen.add(entry.n);records.push(entry);
        }
      }while(records.length<total);
      all=records.reverse();
      loadedPeriod=period;
      download.disabled=!all.length;
      render();status('');
    }catch{
      if(ticket!==epoch)return;
      status('Could not verify the complete month. Check your connection and refresh.');
    }finally{
      if(ticket===epoch)el('reload').disabled=false;
    }
  }
  download.onclick=async()=>{
    if(!all.length||month.value!==loadedPeriod||!key||download.disabled)return;
    const ticket=epoch, period=loadedPeriod;
    download.disabled=true;
    status('Preparing the entire month, including filtered rows…');
    try {
      await loadPdfTools();
      if(ticket!==epoch||month.value!==period||!key)return;
      const report=monthlyReport(period,all);
      report.save('APACHE-II-'+period+'.pdf');
      status('Full month PDF prepared · '+all.length+' records. Store it securely.');
    }catch{
      if(ticket===epoch)status('PDF unavailable. Check the connection and retry.');
    }finally{
      if(ticket===epoch)download.disabled=false;
    }
  };
  month.oninput=()=>{if(loadedPeriod!==month.value)download.disabled=true;};
  month.onchange=()=>{day.value='';search.value='';load();};
  day.onchange=search.oninput=render;
  el('reset').onclick=()=>{day.value='';search.value='';render();};
  el('reload').onclick=load;
  el('cancel').onclick=()=>warning.close();
  // The editor receives only the month, sheet row number and a fingerprint.
  // Google checks operator identity and re-reads the row under the script lock.
  function canonical(row) {
    return [row.uhid,row.name,row.age,row.sex,row.diagnosis,row.admitDate,row.apache,
      row.predictedMortality,row.mortalityYN].map(value);
  }
  let proof;
  el('remove').onclick=async()=>{
    if(!selected)return;
    const {row,n}=selected, ticket=epoch, period=month.value;
    el('chosen').textContent=[row.name,row.uhid,iso(row.admitDate),'Row '+n,period].join(' · ');
    proof=null;
    el('confirm').disabled=true;
    el('warningText').textContent='Rechecking the selected row…';
    warning.showModal();
    try{
      const response=await list(period,n-2,1,key);
      const [current]=decode(response,period,n-2);
      const data=JSON.stringify(canonical(row));
      if(current?.n!==n||JSON.stringify(canonical(current.row))!==data)throw Error('changed');
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
      if(ticket!==epoch||!warning.open||selected?.n!==n)return;
      proof=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
      el('warningText').textContent='';
      el('confirm').disabled=false;
    }catch{if(ticket===epoch)el('warningText').textContent='Unable to verify this row. Cancel and refresh the sheet.';}
  };
  el('confirm').onclick=()=>{
    if(!selected||!warning.open||!proof)return;
    const url=el('editor').value.trim();
    if(!/^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]{30,200}\/exec$/.test(url)){
      el('warningText').textContent='Enter the restricted Google web app address from your hospital administrator.';return;
    }
    const dest=new URL(url);
    dest.search=new URLSearchParams({month:month.value,row:String(selected.n),proof});
    window.open(dest.href,'_blank','noopener,noreferrer');
    warning.close();returning=true;
    status('Confirm in the hospital editor, then refresh to verify the sheet.');
  };
  window.addEventListener('focus',()=>{if(returning&&key){returning=false;load();}});
  route();
}
