/* Only the standalone APACHE II view changes. Move the original controls,
 * preserving the hospital form's event handlers, validators and scorer. */
const icons = {
  patient:'<circle cx="12" cy="7" r="4"/><path d="M4.5 21v-2a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v2"/>',
  history:'<path d="M4 6v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 4H6a2 2 0 0 0-2 2M8 12h8m-8 5h5"/><rect x="8" y="2" width="8" height="5" rx="2"/>',
  pulse:'<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  lab:'<path d="M8 3h8m-6 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10"/>',
  wind:'<path d="M3 8h10a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M4 16h9a3 3 0 1 1-3 3"/>',
  outcome:'<path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9m-6 8 4 4L22 5"/>',
  arrow:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  steps:'<path d="M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.15"/>',
  sheet:'<path d="M6 2h8l5 5v15H5V2zM14 2v6h5M8 12h8m-8 4h8m-4-4v4"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  back:'<path d="M20 12H4m7 7-7-7 7-7"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 0 .3 9M14 10l-.3 5"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  refresh:'<path d="M21 5v6h-6M3 19v-6h6M4 9a8.5 8.5 0 0 1 16-1l1 3M3 13l1 3a8.5 8.5 0 0 0 16-1"/>'
};
const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[name]+'</svg>';

document.querySelector('#help').onclick=()=>document.querySelector('#methods').showModal();

async function mountWorkspace(app) {
  const doc=app.document, by=id=>doc.getElementById(id), form=by('panelForm');
  const css=doc.createElement('link');
  css.rel='stylesheet';
  css.href='/tools/apache-2/studio.css?v=10';
  const loaded=new Promise((yes,no)=>{css.onload=yes;css.onerror=no;});
  doc.head.append(css);
  await loaded;
  for(const link of doc.querySelectorAll('link[rel=stylesheet]')) if(link!==css)link.disabled=true;
  doc.body.className='workspace';
  const slot=id=>'<span data-slot="'+id+'"></span>';
  const field=(id,title,unit='',wide=false)=>
    '<div class="field '+(wide?'full':'')+'"><label for="'+id+'">'+title+'</label><div class="control">'+
    slot(id)+(unit?'<span class="unit">'+unit+'</span>':'')+'</div>'+
    (id==='uhid'?slot('dupIndicator'):'')+'</div>';
  const heading=(name,title,tip='')=>'<div class="section-head"><i>'+icon(name)+'</i><h2>'+title+'</h2>'+
    (tip?'<button class="info" type="button" aria-expanded="false" aria-label="About '+title+'">'+icon('info')+'</button>':'')+'</div>'+
    (tip?'<p class="tip" hidden>'+tip+'</p>':'');
  const steps=['Patient','Clinical','Labs & O₂','Review'];
  const html=`
  <div class="intro">
    <div><div class="title"><h1 id="calculator-title">APACHE II</h1><span>Adult ICU</span></div>
    <p>Severity of illness assessment</p></div>
    <div class="layout" role="group" aria-label="Layout">
      <button id="guided">${icon('steps')}Guided</button><button id="all">${icon('grid')}All fields</button>
    </div>
  </div>
  <nav class="stepper" aria-label="Assessment steps">${steps.map((s,i)=>'<button data-calculator-step="'+i+'"><b>'+(i+1)+'</b><span>'+s+'</span></button>').join('')}</nav>
  <div class="columns">
    <div class="column demographics">
      <section class="tile" data-calculator-stage="0">
        ${heading('patient','Patient details','Use the name and unique hospital ID from the admission record. The hospital ID is checked for duplicates.')}
        <div class="fields patient">
          ${field('patientName','Full name','',true)}
          ${field('uhid','Hospital ID (UHID)','',true)}
          ${field('age','Age','yr')}${field('sex','Sex')}
          <p class="full tip" id="ageNote" hidden>APACHE II is an adult ICU score. Its mortality estimates are not validated for children.</p>
          ${field('admitDate','ICU admission')}${field('gcs','Glasgow Coma Scale','',false)}
          ${field('diagnosis','Diagnosis','',true)}
        </div>
      </section>
      <section class="tile" data-calculator-stage="1">
        ${heading('history','Chronic health','Severe organ insufficiency or immunocompromise must predate admission. For eligible patients, elective surgery adds 2 points, emergency surgery or nonoperative care adds 5.')}
        <p class="question">Severe chronic organ failure or immunocompromise?</p>${slot('chronicGrp')}
        ${slot('surgTypeWrap')}
      </section>
    </div>
    <div class="column clinical">
      <section class="tile" data-calculator-stage="1">
        ${heading('pulse','Vital signs','Use the most abnormal measurements in the first 24 hours of ICU care. Enter temperature in Fahrenheit and mean arterial pressure in mmHg.')}
        <div class="fields">${field('tempF','Temperature','°F')}${field('map','Mean arterial pressure','mmHg')}
          ${field('hr','Heart rate','bpm')}${field('rr','Respiratory rate','/min')}</div>
      </section>
      <section class="tile" data-calculator-stage="2">
        ${heading('wind','Oxygenation','For FiO₂ below 50% or a non-intubated patient, enter PaO₂. At 50% or above, enter the A–a oxygen gradient.')}
        <div class="fields oxygen"><div><label>FiO₂</label>${slot('fio2Grp')}</div>
        <div id="po2Wrap">${field('pao2','PaO₂','mmHg')}</div>
        <div id="aagradWrap" style="display:none">${field('aagrad','A–a gradient','mmHg')}</div></div>
        <div class="rule"></div>
        ${heading('lab','Laboratory values','Use arterial pH when available. Bicarbonate is used only when pH is unavailable. Acute renal failure doubles the creatinine points.')}
        <div class="fields labs">
          ${field('ph','Arterial pH')}${field('hco3','HCO₃⁻','mEq/L')}
          ${field('na','Sodium','mEq/L')}${field('k','Potassium','mEq/L')}
          ${field('cr','Creatinine','mg/dL')}${field('wbc','WBC','k/µL')}
          ${field('hct','Hematocrit','%')}<div><label>Acute renal failure</label>${slot('arfGrp')}</div>
        </div>
      </section>
    </div>
    <div class="column review" data-calculator-stage="3">
      <section class="tile outcome">${heading('outcome','Outcome','Record the observed hospital outcome separately from the estimated mortality percentages.')}
        <p class="question">In-hospital mortality?</p>${slot('mortalityGrp')}
      </section>
      <section class="score">
        <span class="kicker">APACHE II SCORE</span>
        <div id="unscored"><div class="total">— <small>/ 71</small></div>
          <div class="risks"><div>Non-operative<strong>—</strong></div><div>Post-operative<strong>—</strong></div></div>
        </div>
        <div id="resultsCard" aria-live="polite" hidden>
          <div class="total"><span id="resApache"></span><small>/ 71</small></div>
          <div class="risks"><div>Non-operative<strong id="resMortNon"></strong></div><div>Post-operative<strong id="resMortPost"></strong></div></div>
        </div>
        <p id="riskNote">Estimated mortality by score band</p>
        <details id="breakdown" hidden><summary>Score breakdown</summary><div id="points"></div></details>
      </section>
      <section class="tile send">
        <div class="progress-label"><h2>Completion</h2><b id="count"></b></div>
        <progress id="completion" value="0" max="19"></progress>
        ${slot('incompleteNote')}${slot('btnSubmit')}
      </section>
    </div>
  </div>
  <div class="actions"><button id="calculatorBack">${icon('back')}Back</button><span id="calculatorProgress"></span><button id="calculatorNext">Continue ${icon('arrow')}</button></div>`;
  const tree=doc.createElement('div');
  tree.innerHTML=html;
  for(const placeholder of tree.querySelectorAll('[data-slot]')) placeholder.replaceWith(by(placeholder.dataset.slot));
  form.replaceChildren(...tree.childNodes);
  by('actionDock').remove();
  const titles={patientName:'Enter full name',uhid:'Enter hospital ID',age:'0–120',diagnosis:'Primary ICU diagnosis',gcs:'3–15',ph:'6.8–7.8',hco3:'If no pH'};
  for(const el of form.querySelectorAll('input:not([type=radio])')){
    el.placeholder=titles[el.id]||'—';
    if(el.type==='number'&&el.inputMode!=='decimal')el.inputMode='numeric';
  }
  by('dupIndicator').style.display='none';
  by('surgTypeWrap').querySelector('label').textContent='Surgical context';
  for(const [name,labels] of Object.entries({chronic:['No','Yes'],mortality:['Yes','No'],fio2:['< 50%','≥ 50%']})){
    form.querySelectorAll('input[name='+name+']').forEach((radio,i)=>{
      radio.parentElement.lastChild.textContent=' '+labels[i];
    });
  }
  for(const [id,title] of Object.entries({chronicGrp:'Severe chronic organ failure or immunocompromise',arfGrp:'Acute renal failure',fio2Grp:'FiO₂ category',mortalityGrp:'In-hospital mortality'})){
    by(id).setAttribute('role','group');by(id).setAttribute('aria-label',title);
  }
  by('btnSubmit').innerHTML=icon('sheet')+'Submit to Google Sheets';
  form.querySelectorAll('.info').forEach(button=>button.onclick=()=>{
    const hint=button.parentNode.nextElementSibling;
    hint.hidden=!hint.hidden;button.setAttribute('aria-expanded',String(!hint.hidden));
  });
  let index=0, choice=null, all=false;
  const stages=[...form.querySelectorAll('[data-calculator-stage]')];
  const tabs=[...form.querySelectorAll('[data-calculator-step]')];
  function render() {
    const device=document.documentElement.dataset.device;
    all=device==='desktop'?choice!=='guided':device==='wide'&&choice!=='guided';
    form.dataset.view=all?'all':'guided';
    form.dataset.step=index;
    form.dataset.device=device;
    by('all').setAttribute('aria-pressed',String(all));
    by('guided').setAttribute('aria-pressed',String(!all));
    tabs.forEach((tab,i)=>tab.setAttribute('aria-current',i===index?'step':'false'));
    stages.forEach(section=>section.hidden=!all&&index!==Number(section.dataset.calculatorStage));
    by('calculatorProgress').textContent=(index+1)+' of 4';
    const destination=form.querySelector(!all&&index===3?'.actions':'.send');
    if(by('btnSubmit').parentElement!==destination) destination.append(by('btnSubmit'));
    by('calculatorBack').hidden=index===0;
    by('calculatorNext').hidden=index===3;
  }
  function go(i) {
    index=Math.min(3,Math.max(0,i));render();
    if(!all)app.scrollTo(0,0);
  }
  tabs.forEach((button,i)=>button.onclick=()=>go(i));
  by('calculatorBack').onclick=()=>go(index-1);
  by('calculatorNext').onclick=()=>go(index+1);
  for(const mode of ['guided','all'])by(mode).onclick=()=>{choice=mode;go(index);};
  form.addEventListener('focusin',e=>{
    const target=e.target.closest('[data-calculator-stage]');
    if(all&&target)index=Number(target.dataset.calculatorStage);
  });
  window.addEventListener('resize',render);
  render();
  await doc.fonts.load('600 16px Manrope');
  const required=['patientName','uhid','age','sex','admitDate','diagnosis','gcs','tempF','map','rr','hr','na','k','cr','wbc','hct'];
  return function update(ready) {
    const filled=id=>Boolean(by(id).value.trim()&&by(id).validity.valid);
    const n=required.filter(filled).length+Number(filled(app.radioVal('fio2')==='<50%'?'pao2':'aagrad'))+
       Number(filled('ph')||filled('hco3'))+Number(Boolean(app.radioVal('mortality')));
    const child=filled('age') && by('age').valueAsNumber<18;
    by('ageNote').hidden=!child;
    by('riskNote').textContent=child ? 'Adult score only. Do not use these estimates for pediatric decisions.' : 'Estimated mortality by score band';
    by('count').textContent=n+' / 19';
    by('completion').value=n;
    by('completion').setAttribute('aria-label','Completed fields');
    by('unscored').hidden=ready;
    by('breakdown').hidden=!ready;
    if(!ready)return;
    const snap=app.snapshotInputsForCompute();
    const total=app.computeCached().apacheII;
    const age=app.agePoints(snap.age), chronic=app.chronicPoints(snap.chronic,snap.surgtype);
    by('resApache').textContent=total;
    by('points').innerHTML='<p>Acute physiology <b>'+(total-age-chronic)+'</b></p><p>Age <b>'+age+'</b></p><p>Chronic health <b>'+chronic+'</b></p>';
  };
}
