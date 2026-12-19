/* Keep the original bedside calculation, nine-column row, IST month and
 * Google Apps Script transport together. This wrapper runs only on /apache-2/.
 * It never imports a key, configures an endpoint or posts to the score-only API. */
(() => {
  'use strict';
  const frame = document.querySelector('iframe');
  const notice = document.querySelector('#status');
  const next = document.querySelector('#next');
  let busy = false;
  const show = (message, saved = false) => {
    notice.textContent = message;
    notice.dataset.saved = String(saved);
  };
  const uncertain = 'Google Sheets has not confirmed this entry. Check the monthly sheet before submitting again.';
  const recheck = document.createElement('button');
  recheck.type = 'button';
  recheck.textContent = 'Check status without resending';
  recheck.hidden = true;
  notice.after(recheck);

  // Never display a raw server error. It can include part of the submitted row.
  function replyProblem(reply, month) {
    const detail = String(reply?.error || reply?.message || '');
    const ref = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(reply?.reqId)
      ? ' Reference ' + reply.reqId + '.' : '';
    const failed = reply?.ok === false || reply?.success === false || reply?.error;
    if (reply?.duplicate === true || reply?.isDuplicate === true ||
        reply?.tag === 'duplicate_entry' || reply?.status === 'duplicate_entry')
      return {message:'Google Sheets flagged a possible duplicate.' + ref};
    if (reply?.ok === false && reply.success !== true && /^unauthorized$/i.test(detail.trim()))
      return {message:'Google Sheets refused access. Ask the administrator to check the connection.' + ref, rejected:true};
    if (reply?.ok === false && reply.success !== true && /^bad row:/i.test(detail))
      return {message:'Google Sheets rejected the row format. Review the entry or contact the administrator.' + ref, rejected:true};
    if (failed && /quota|limit exceeded|too many times/i.test(detail))
      return {message:'Google Apps Script reported a usage limit.' + ref};
    if (failed && /permission|access denied|protected/i.test(detail))
      return {message:'Google Sheets reported a permission problem.' + ref};
    if (failed) return {message:'Google Sheets returned an error.' + ref};
    if (reply?.month && reply.month !== month)
      return {message:'Google Sheets replied for a different month.' + ref};
    return null;
  }

  /* A tab reload, lost response or second tab must not issue another POST.
   * Store only a digest and delivery state. The existing site clears web
   * storage on reload, so use an IndexedDB transaction as the claim. */
  async function claim(key, state, replaceAt, started = Date.now()) {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('icu-apache-receipts', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('delivery');
      open.onerror = open.onblocked = () => reject(new Error());
      open.onsuccess = () => resolve(open.result);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('delivery', 'readwrite');
        const store = tx.objectStore('delivery');
        const read = store.get(key);
        read.onsuccess = () => {
          const ownPending = read.result?.state === 'pending' && read.result.at === replaceAt;
          if (state === 'rejected') {
            if (ownPending) store.delete(key);
          } else if ((!read.result && replaceAt === undefined) || state === 'saved' || ownPending) {
            store.put({ state, at: started }, key);
          }
        };
        tx.oncomplete = () => resolve(read.result);
        tx.onabort = () => reject(new Error());
      });
    } finally { db.close(); }
  }

  async function admissionKey(row) {
    return fingerprint(JSON.stringify([String(row[0]).trim().toUpperCase(), row[5]]));
  }
  async function fingerprint(key) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  }

  async function install() {
    const app = frame.contentWindow;
    const doc = frame.contentDocument;
    const form = doc.getElementById('panelForm');
    const submit = doc.getElementById('btnSubmit');
    if (!form || !submit || !app.buildPayloadStrict || !app.postOnline || !app.checkDuplicateNow)
      throw new Error();
    app.setMainTab('form');
    // Limit the mounted view to the original clinical form and its action dock.
    doc.querySelectorAll('.masthead,.skip-link,#panelControls,#panelHelp,#devPanel,#devBackdrop,#btnDownload,#panelAiDoc iframe').forEach(e => e.remove());
    for (const input of form.querySelectorAll('input,select')) input.autocomplete = 'off';

    // Some Apps Script deployments return to top instead of the parent.
    // Apply the same frame, origin and callback checks to either route.
    window.onmessage = event => {
      if (event.data?.__APACHE_BRIDGE__ === true)
        app.dispatchEvent(new app.MessageEvent('message', { data:event.data, origin:event.origin, source:event.source }));
    };

    // Accept callbacks only from Google, for the currently mounted bridge.
    // Apps Script may post from a sandbox nested inside the bridge iframe.
    app.addEventListener('message', event => {
      const reply = event.data;
      if (reply?.__APACHE_BRIDGE__ !== true) return;
      let valid = false;
      try {
        const origin = new URL(event.origin);
        const trusted = origin.protocol === 'https:' &&
          (origin.hostname === 'script.google.com' || origin.hostname === 'script.googleusercontent.com'
          || origin.hostname.endsWith('-script.googleusercontent.com'));
        // The old check uses a callback parameter, while the append names its frame.
        const target = Array.from(doc.querySelectorAll('iframe')).find(el =>
          el.name === 'apacheBridge_' + reply.cb ||
          (el.src && new URL(el.src).searchParams.get('cb') === reply.cb));
        let source = event.source;
        for (let depth = 0; trusted && target && source && depth < 5; depth++) {
          if (source === target.contentWindow) { valid = true; break; }
          if (source === source.parent) break;
          source = source.parent;
        }
      } catch { /* Reject an invalid origin or detached window. */ }
      if (!valid) event.stopImmediatePropagation();
    }, true);

    // Older builds persisted the defaults as if they were custom overrides.
    // Pin the destination, not the presence of developer settings or a credential.
    const connectionUrl = () => app.sanitizeExecUrl(app.currentConn().url);
    const hospitalUrl = connectionUrl();
    const defaultConnection = () => hospitalUrl === connectionUrl();
    if (await fingerprint(hospitalUrl) !== 'cb48286d0834ff95187daffbe2ff6d10d41a4445023db85fe98e3e345d884dc8') {
      show('Custom connection detected. Use a browser with the hospital default connection.');
      return;
    }
    /* Apps Script's HTML bridge needs a second frame and external scripts.
     * In production those took longer than the old 22 s deadline. Use the
     * same deployment's JSON interface first. Retry reads only. A lost POST
     * response can already represent a committed row in the hospital Sheet. */
    const bridgeWrite = app.bridgePost;
    async function requestJSON(url, options, timeout) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const response = await fetch(url, { ...options, signal: controller.signal,
          credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer' });
        if (!response.ok) throw Error('transport');
        return await response.json();
      } finally { clearTimeout(timer); }
    }

    // Select the proven transport before invoking the original row writer.
    // Never fall back from one write transport to another after dispatch.
    let useBridge = false;
    app.bridgePost = async (url, payload, options) => {
      if (url !== hospitalUrl || !defaultConnection()) throw Error('connection');
      let reply;
      try {
        reply = useBridge ? await bridgeWrite(url, payload, options)
          : await requestJSON(url, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'},
              body:JSON.stringify(payload)}, options.hardTimeoutMs);
      } catch (error) {
        const failure = {message: error.name === 'AbortError' || error.message === 'Bridge POST timeout'
          ? 'Timed out waiting for Google Sheets.'
          : error.name === 'SyntaxError' ? 'Google Sheets returned an unreadable reply.'
          : 'The connection to Google Sheets failed during submission.'};
        throw Object.assign(Error("transport"), {failure});
      }
      let failure = replyProblem(reply, payload.month);
      if (failure || !app.isOkish(reply)) {
        failure ||= {message:'Google Sheets returned an unrecognized receipt.'};
        throw Object.assign(Error('receipt'), {failure});
      }
      return reply;
    };

    const identity = () => ({
      uhid:app.valStr('uhid'), patientName:app.valStr('patientName'), month:app.istMonthYYYYMM()
    });
    async function lookup(id) {
      if (!defaultConnection()) throw Error('connection');
      const {secret} = app.currentConn();
      const params = {action:'check', ...id, name:id.patientName, auth:secret, authToken:secret};
      const url = new URL(hospitalUrl);
      url.search = new URLSearchParams(params);
      let reply, bridge = false;
      try {
        reply = await requestJSON(url, {}, 30000);
      } catch {
        if (!navigator.onLine) throw Error('offline');
        // Some hospital browsers block cross-origin fetch. The old bridge
        // remains available, with its origin and callback checks intact.
        bridge = true;
        reply = await app.bridgeGet(hospitalUrl, params, {hardTimeoutMs:60000});
      }
      if (!reply || reply.ok === false || reply.success === false || reply.error ||
          (reply.month && reply.month !== id.month)) throw Error('receiver');
      const duplicate = app.looksDuplicate(reply);
      if (!duplicate && !(reply.duplicate === false || reply.isDuplicate === false ||
          reply.matches === 0 || reply.status === 'no_duplicate' ||
          Array.isArray(reply.matches) || Array.isArray(reply.duplicates))) throw Error('format');
      return {duplicate, bridge};
    }

    // A match by name or UHID alone cannot prove this particular row was saved.
    // This action is read-only, bypasses the pre-submit cache and never unlocks
    // submits a row. A manual retry still requires the original time guard
    // and independent confirmation that the prior row is missing.
    function pending(id, reason, attemptedAt) {
      show(reason + ' ' + uncertain);
      recheck.hidden = false;
      recheck.onclick = async () => {
        recheck.disabled = true;
        show('Checking ' + id.month + ' without resending…');
        try {
          const result = await lookup(id);
          if (!result.duplicate && Date.now() - attemptedAt >= 120000 &&
              JSON.stringify(id) === JSON.stringify(identity())) {
            check = null;
            form.inert = false;
            recheck.hidden = true;
            refresh();
            return show('No match found for ' + id.month + '. No new entry sent. Only retry if you have verified the row is missing in the monthly sheet.');
          }
          show((result.duplicate
            ? 'Google Sheets found a possible match for ' + id.month + '. Verify the row before doing anything else.'
            : 'No match found for ' + id.month + ' yet. Verify the monthly sheet before retrying.') +
            ' No new entry sent.');
        } catch {
          show('The status check failed. No new entry sent. ' + uncertain);
        } finally { recheck.disabled = false; }
      };
    }

    // Blur and Submit share the same in-flight check. A stale lookup can
    // never approve a different UHID, name or month. Cache no patient rows.
    // The legacy indicator hides after two seconds, even if the operator
    // has moved on to History. Keep the actual result next to the UHID until
    // the identity changes. A match and a network error are distinct states.
    const indicator = doc.getElementById('dupIndicator');
    indicator.setAttribute('role', 'status');
    indicator.setAttribute('aria-live', 'polite');
    function reportCheck(state, message) {
      indicator.dataset.state = state;
      indicator.textContent = message;
      indicator.style.display = message ? 'block' : 'none';
      indicator.style.whiteSpace = 'normal';
      indicator.style.color = ({duplicate:'#835009', error:'#9b2323'})[state] || '#176352';
    }
    let check;
    function checkAdmission() {
      const id = identity();
      const key = JSON.stringify(id);
      if (check?.key === key && check.expires > Date.now()) return check.promise;
      const active = {key, expires:Infinity};
      check = active;
      reportCheck('checking', 'Checking admission…');
      active.promise = lookup(id).then(result => {
        if (active !== check || JSON.stringify(identity()) !== key) return null;
        active.expires = Date.now() + 30000;
        if (result.duplicate) reportCheck('duplicate','Possible duplicate. Check this admission.');
        else reportCheck('none','No duplicates');
        return result;
      }).catch(error => {
        if (active !== check) return null;
        check = null;
        const reason = error.message === 'receiver' || error.message === 'connection'
          ? 'Google Sheets rejected the check. Verify the hospital connection.'
          : error.message === 'format' ? 'Google Sheets returned an unrecognized reply.'
          : 'Could not reach Google Sheets. Check connectivity and retry.';
        reportCheck('error', reason);
        return {error:reason};
      });
      return active.promise;
    }
    for (const id of ['patientName','uhid','patientNameMini','uhidMini']) {
      const input = doc.getElementById(id);
      if (!input) continue;
      input.removeEventListener('blur',app.onBlurTrigger,true);
      input.removeEventListener('focus',app.onFocusCancel,true);
      input.addEventListener('input', () => {
        check = null;
        reportCheck('', '');
        if (!busy) show('');
      });
      input.addEventListener('blur', () => {
        if (app.bothFilled() && !busy) checkAdmission();
      });
    }

    /* The embedded form toggles data-visible but the host stylesheet ignores
     * it. Keep the score, correction link and submit gate on one decision,
     * including when a delayed calculation fires during a Sheets request. */
    const note = doc.getElementById('incompleteNote');
    const card = doc.getElementById('resultsCard');
    const fix = doc.createElement('button');
    fix.type = 'button';
    fix.style.cssText = 'width:100%;text-align:left;white-space:normal;color:#813d12';
    note.replaceChildren(fix);
    const field = id => doc.getElementById(id);
    field('age').min = '18';
    // Preserve actual lab precision. step=0.1 rejected values such as Cr 1.23
    // after the original scoring function had accepted them.
    for (const input of form.querySelectorAll('input[type=number]')) {
      if (!['age','gcs','hr','rr'].includes(input.id)) {
        input.step = 'any';
        input.inputMode = 'decimal';
      }
    }
    function problem() {
      for (const input of form.querySelectorAll('input,select')) {
        if (input.type === 'radio') {
          if (input.name === 'mortality' && !app.radioVal('mortality'))
            return [input,'Select mortality Y or N'];
          continue;
        }
        const label = input.labels?.[0]?.firstChild?.textContent.trim().replace(/\*$/, '') || input.id;
        if (input.validity.badInput) return [input,'Check ' + label];
        if (input.required && !input.value.trim()) return [input,'Enter ' + label];
        if (!input.validity.valid) return [input,label + ' · ' + input.validationMessage];
        if (input.id === 'ph' && !input.value && !field('hco3').value)
          return [input,'Enter arterial pH or HCO₃⁻ in Labs'];
        if (['uhid','patientName','diagnosis'].includes(input.id) && /^[=+@-]/.test(input.value.trim()))
          return [input,'Remove formula prefix from ' + label];
      }
      return null;
    }
    const calculate = app.runComputeAndUI;
    function refresh() {
      calculate();
      const issue = problem();
      const blocked = Boolean(issue || submit.disabled);
      submit.disabled = blocked || busy || form.inert;
      card.hidden = blocked;
      note.hidden = !blocked;
      note.dataset.visible = String(blocked);
      if (blocked) fix.textContent = issue?.[1] || app.validateLight().why;
      return !submit.disabled;
    }
    fix.onclick = () => {
      const [input] = problem() || [];
      if (!input) return refresh();
      const step = input.closest('[data-calculator-stage]')?.dataset.calculatorStage;
      const tab = input.closest('.tab-panel')?.id.slice(4);
      if (step) form.querySelector('[data-calculator-step="' + step + '"]').click();
      if (tab) form.querySelector('[data-tab="' + tab + '"]').click();
      input.focus({preventScroll:true});
      input.scrollIntoView({block:'center'});
    };
    app.runComputeAndUI = refresh;
    for (const event of ['input','change']) form.addEventListener(event, () => {
      if (!busy && !form.inert) { show(''); refresh(); }
    });
    app.addEventListener('pageshow',refresh);
    refresh();

    submit.addEventListener('click', async event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (busy || !refresh()) return;
      busy = true;
      submit.disabled = true;
      let claimed = false, saved = false;
      const id = identity();
      let key, started;
      recheck.hidden = true;
      try {
        const { sheetRow: row } = app.buildPayloadStrict();
        if (!Array.isArray(row) || row.length !== 9 || !Number.isInteger(row[6]) || row[6] < 0 || row[6] > 71)
          return show('Check the APACHE II score before submitting.');
        if (navigator.onLine === false)
          return show('Offline. Keep this form open and submit once connected.');
        if (!defaultConnection()) throw new Error();
        form.inert = true;
        show('Checking for an existing admission…');
        const result = await checkAdmission();
        if (!result || result.error) return show((result?.error || 'Admission changed. Please retry.') + ' No entry sent.');
        useBridge = result.bridge;
        if (result.duplicate && !confirm('Possible duplicate. Have you verified this is a separate admission?'))
          return show('No entry sent. Check the admission before continuing.');
        key = await admissionKey(row);
        if (!defaultConnection() || check?.key !== JSON.stringify(identity()) ||
            JSON.stringify(app.buildPayloadStrict().sheetRow) !== JSON.stringify(row))
          return show('Admission changed. Review and submit again. No entry sent.');
        started = Date.now();
        const previous = await claim(key, 'pending', undefined, started);
        if (previous?.state === 'saved') { claimed = true; return show('Already submitted for this admission. No second row sent.'); }
        if (previous) {
          const age = Date.now() - previous.at;
          if (age < 120000 || result.duplicate || !confirm(uncertain +
              ' Only retry if you have independently verified the previous submission is absent. Retry now?')) {
            claimed = true;
            return pending(id, 'An earlier submission is pending. No new entry sent.', previous.at);
          }
          started = Date.now();
          const rechecked = await claim(key, 'pending', previous.at, started);
          if (rechecked?.at !== previous.at || rechecked.state !== 'pending') {
            claimed = true;
            return pending(id, 'The receipt changed in another tab. No new entry sent.', started);
          }
        }
        if (!defaultConnection()) throw new Error();
        claimed = true;
        show('Sending to Google Sheets. Please keep this page open.');
        await app.postOnline(row);
        saved = true;
        await claim(key, 'saved');
        show('Google Sheets confirmed the APACHE II submission.', true);
      } catch (error) {
        const failure = error.failure;
        if (saved) return show('Google Sheets confirmed. Local receipt unavailable. Do not resubmit.', true);
        if (!claimed) return show('Submission stopped before sending. Check the form and browser storage.');
        // Only explicit pre-write rejections can release our own pending claim.
        // A timeout or ambiguous error must never cause a second POST.
        if (failure?.rejected) {
          try {
            await claim(key, 'rejected', started);
            claimed = false;
            check = null;
            return show(failure.message);
          } catch { /* Keep the pending lock if local storage failed. */ }
        }
        pending(id, failure?.message || 'No valid receipt received.', started);
      } finally {
        busy = false;
        form.inert = claimed;
        next.hidden = !claimed;
        refresh();
      }
    }, true);
    next.onclick = () => location.reload();
    frame.className = 'ready';
    show('');
  }

  window.addEventListener('beforeunload', e => {
    if (busy) { e.preventDefault(); e.returnValue = ''; }
  });
  frame.addEventListener('load', async () => {
    frame.className = '';
    try { await install(); }
    catch { show('Hospital form unavailable. Reload this page before entering data.'); }
  });
  frame.src = '/?panel=form';
})();
