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

  /* A tab reload, lost response or second tab must not issue another POST.
   * Store only a digest and delivery state. The existing site clears web
   * storage on reload, so use an IndexedDB transaction as the claim. */
  async function claim(key, state, replaceAt) {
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
          if (!read.result || state === 'saved' || (replaceAt && read.result.state === 'pending' && read.result.at === replaceAt))
            store.put({ state, at: Date.now() }, key);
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
    const check = app.bridgeGet;
    app.bridgeGet = (...args) => {
      if (!defaultConnection()) throw new Error();
      const original = check(...args);
      const verified = original.then(reply => {
        if (!reply || reply.error || reply.success === false || reply.ok === false ||
            !(app.looksDuplicate(reply) || reply.duplicate === false || reply.isDuplicate === false ||
             reply.matches === 0 || Array.isArray(reply.matches) || Array.isArray(reply.duplicates) || app.isOkish(reply))) throw new Error();
        return reply;
      });
      verified._cb = original._cb;
      return verified;
    };

    submit.addEventListener('click', async event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (busy || submit.disabled) return;
      busy = true;
      submit.disabled = true;
      let claimed = false, saved = false;
      try {
        const { sheetRow: row } = app.buildPayloadStrict();
        if (!Array.isArray(row) || row.length !== 9 || !Number.isInteger(row[6]) || row[6] < 0 || row[6] > 71)
          return show('Check the APACHE II score before submitting.');
        if (row[2] < 18 || row[2] > 120 || app.valNum('gcs') < 3 || app.valNum('gcs') > 15
            || Array.from(form.querySelectorAll('input[type=number]')).some(el => el.value && !el.validity.valid))
          return show('Check adult age, GCS and numeric values.');
        if ([row[0], row[1], row[4]].some(s => /^[=+@-]/.test(String(s).trim())))
          return show('Remove spreadsheet formula prefixes from UHID, name or diagnosis.');
        if (navigator.onLine === false)
          return show('Offline. Keep this form open and submit once connected.');
        if (!defaultConnection()) throw new Error();
        form.inert = true;
        show('Checking for an existing admission…');
        await app.checkDuplicateNow();
        const result = doc.getElementById('dupIndicator')?.dataset.state;
        if (result === 'error' || result === 'checking' || result === undefined)
          return show('Duplicate check unavailable. No entry sent. Retry when connected.');
        if (result !== 'none' && !confirm('Possible duplicate. Have you verified this is a separate admission?'))
          return show('No entry sent. Check the admission before continuing.');
        const key = await admissionKey(row);
        if (!defaultConnection()) throw new Error();
        const previous = await claim(key, 'pending');
        if (previous?.state === 'saved') { claimed = true; return show('Already submitted for this admission. No second row sent.'); }
        if (previous) {
          const age = Date.now() - previous.at;
          if (age < 120000 || result !== 'none' || !confirm(uncertain +
              ' Only retry if you have independently verified the previous submission is absent. Retry now?'))
            return show(uncertain);
          const rechecked = await claim(key, 'pending', previous.at);
          if (rechecked?.at !== previous.at || rechecked.state !== 'pending') return show(uncertain);
        }
        if (!defaultConnection()) throw new Error();
        claimed = true;
        show('Sending to Google Sheets. Please keep this page open.');
        const reply = await app.postOnline(row);
        if (!app.isOkish(reply) || reply.error || reply.ok === false || reply.success === false || reply.duplicate || reply.tag === 'duplicate_entry')
          throw new Error();
        saved = true;
        await claim(key, 'saved');
        show('Google Sheets confirmed the APACHE II submission.', true);
      } catch {
        show(saved ? 'Google Sheets confirmed. Local receipt unavailable. Do not resubmit.'
          : claimed ? uncertain : 'Submission stopped before sending. Check the form and browser storage.');
      } finally {
        busy = false;
        form.inert = claimed;
        submit.disabled = claimed;
        next.hidden = !claimed;
        if (!claimed) app.scheduleCompute();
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
