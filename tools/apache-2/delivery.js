/* Shared by the APACHE II page and its message-only service worker.
 * The worker controls no form pages and never intercepts or caches requests.
 * Patient data and connection details are held only for the current task. */
const hospitalFingerprint = 'cb48286d0834ff95187daffbe2ff6d10d41a4445023db85fe98e3e345d884dc8';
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
async function claim(key, state, replaceAt, started = Date.now(), proof = {}) {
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
        if (state === 'inspect') return;
        if (state === 'rejected') {
          if (ownPending) store.delete(key);
        } else if ((!read.result && replaceAt === undefined) || ownPending) {
          store.put({ state, at: started, ...proof }, key);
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

function rowNumber(item) {
  const value = item?.rowNumber ?? item?.rowIndex ?? item?.row ?? item;
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) &&
    Number(value) >= 2 ? Number(value) : null;
}

function parseCheck(reply, month, bridge = false) {
  if (!reply || reply.ok === false || reply.success === false || reply.error ||
      (reply.month && reply.month !== month)) throw Error('receiver');
  const rows = [reply.rows, reply.matches, reply.duplicates].filter(Array.isArray).flat();
  const duplicate = reply.tag === 'duplicate_entry' || reply.status === 'duplicate_entry' ||
      reply.duplicate === true || reply.isDuplicate === true || Number(reply.matches) > 0 || rows.length > 0;
  if (!duplicate && !(reply.duplicate === false || reply.isDuplicate === false ||
      reply.matches === 0 || reply.status === 'no_duplicate' ||
      Array.isArray(reply.matches) || Array.isArray(reply.duplicates))) throw Error('format');
  const verified = reply.ok === true && reply.month === month && reply.duplicate !== false &&
    reply.isDuplicate !== false && reply.status !== 'no_duplicate' && reply.matches !== 0;
  return {duplicate, bridge, rows, verified};
}

function currentMonth() {
  const date = new Date();
  const timeZone = 'Asia/Kolkata';
  return date.toLocaleString('en-CA', {timeZone, year:'numeric'}) + '-' +
    date.toLocaleString('en-CA', {timeZone, month:'2-digit'});
}

// Look up the month on each submission. The preview under the UHID field is
// informational only. LIST offsets count data rows, starting at sheet row 2.
async function checkLatest(job, read) {
  const {month, row} = job;
  const normalize = value => String(value ?? '').trim().toUpperCase();
  const id = normalize(row[0]);
  const dateOf = item => normalize(item.admissionDate ?? item.admitDate).replace(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (_,d,m,y) => y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'));
  async function list(offset, limit, total) {
    const page = await read({tag:'LIST', month, offset, limit});
    if (page?.ok !== true || page.error || page.success === false || page.month !== month ||
        page.offset !== offset || !Number.isSafeInteger(page.total) || page.total < offset ||
        (total !== undefined && page.total !== total) || !Array.isArray(page.patients) ||
        page.returned !== page.patients.length || page.returned !== Math.min(limit,page.total-offset))
      throw Error('incomplete');
    page.patients.forEach((item,i) => {
      if (rowNumber(item) !== offset+i+2 || !normalize(item.uhid)) throw Error('invalid row');
    });
    return page;
  }
  const [reply, first] = await Promise.all([
    read({action:'check',month,uhid:row[0]}), list(0,2)
  ]);
  if (reply?.ok !== true || reply.month !== month) throw Error('lookup');
  const before = parseCheck(reply, month);
  const references = [...new Set(before.rows.map(rowNumber))];
  const {total} = first;
  const recent = total <= 2 ? first : await list(total-2,2,total);
  const known = new Map();
  for (const item of [...first.patients,...recent.patients]) known.set(item.rowNumber,item);
  const sameAdmission = item => {
    if (normalize(item.uhid) !== id) return false;
    const date = dateOf(item);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('invalid date');
    return date === row[5];
  };
  // A prior row with this UHID and admission date is never overridable,
  // even if the score, outcome, or other values have subsequently changed.
  const duplicate = [...known.values()].find(sameAdmission);
  if (duplicate) return {before, duplicate:duplicate.rowNumber};
  if (before.duplicate) {
    if (!references.length || references.includes(null) ||
        (Number.isInteger(reply.matches) && reply.matches !== references.length))
      throw Error('incomplete matches');
    for (const n of references) {
      const item = known.get(n) || (await list(n-2,1,total)).patients[0];
      if (!item || normalize(item.uhid) !== id) throw Error('changed match');
      if (sameAdmission(item)) return {before, duplicate:n};
    }
  }
  // A recognized UHID on a different date may be a genuine readmission.
  const matched = [...known.values()].filter(item => normalize(item.uhid) === id);
  before.rows = [...new Set([...references,...matched.map(rowNumber)])];
  before.duplicate = before.rows.length > 0;
  return {before};
}

async function deliver(job, sending, bridgeRead) {
  const {url, secret, month, row, retryAt} = job;
  const stopped = message => ({status:'stopped', message});
  if (await fingerprint(url) !== hospitalFingerprint || !Array.isArray(row) || row.length !== 9)
    return stopped('Invalid connection or entry. No entry sent.');
  const key = await admissionKey(row);
  const digest = await fingerprint(JSON.stringify([month,row]));
  const existing = (previous,before) => ({status:'existing', previous, key, before, same:previous.digest === digest});
  // Resolve known receipts without requiring another network request.
  const receipt = await claim(key,'inspect');
  if (receipt?.state === 'saved') return existing(receipt);
  const read = async params => {
    const query = {...params,auth:secret,authToken:secret};
    if (bridgeRead) return bridgeRead(url,query);
    const target = new URL(url);
    target.search = new URLSearchParams(query);
    try { return await requestJSON(target,{},30000); }
    catch { throw Error('transport'); }
  };
  let before, duplicate;
  try {
    ({before,duplicate} = await checkLatest(job,read));
    before.bridge = Boolean(bridgeRead);
  } catch (error) {
    if (!bridgeRead && error.message === 'transport') return {status:'check'};
    return stopped('Could not verify the last two records and admission. No entry sent. Refresh Records and try again.');
  }
  if (currentMonth() !== month) return stopped('The sheet month changed. No entry sent.');
  if (receipt && retryAt === undefined) return existing(receipt,before);
  if (duplicate)
    return stopped('Already recorded in row '+duplicate+' for this hospital ID and admission date. No entry sent.');
  if (before.duplicate && !job.approved) return {status:'review',before};
  const at = Date.now();
  const proof = {digest,hadMatch:before.duplicate};
  // The final atomic claim also protects two tabs that passed the same reads.
  const previous = await claim(key,'pending',retryAt,at,proof);
  if (retryAt !== undefined && (previous?.at !== retryAt || previous.state !== 'pending'))
    return stopped('The receipt changed in another tab. No new entry sent. Check the monthly sheet.');
  if (previous && retryAt === undefined) return existing(previous,before);

  const pending = message => ({status:'uncertain', key, at, before, message});
  // Never let a detached client or broken status channel cancel the append.
  try { sending(); } catch {}
  let reply;
  try {
    reply = await requestJSON(url, {
      method:'POST', keepalive:true, headers:{'Content-Type':'text/plain;charset=utf-8'},
      body:JSON.stringify({authToken:secret, auth:secret, month, sheetRow:row})
    }, 75000);
  } catch (error) {
    return pending(error.name === 'AbortError' ? 'Timed out waiting for Google Sheets.'
      : error.name === 'SyntaxError' ? 'Google Sheets returned an unreadable reply.'
      : 'The connection to Google Sheets failed during submission.');
  }
  const failure = replyProblem(reply, month);
  if (failure?.rejected) {
    try {
      await claim(key, 'rejected', at);
      return stopped(failure.message);
    } catch { return pending(failure.message); }
  }
  if (failure) return pending(failure.message);
  if (!(reply?.ok === true || reply?.success === true ||
        [reply?.status,reply?.result].some(value => String(value).toLowerCase() === 'ok')))
    return pending('Google Sheets returned an unrecognized receipt.');
  const message = await saveReceipt(key, at, 'Google Sheets confirmed the APACHE II submission.');
  return {status:'saved', message};
}

async function saveReceipt(key, at, message) {
  try {
    const receipt = await claim(key, 'saved', at);
    if (receipt?.state !== 'saved' && receipt?.at !== at) throw Error('changed');
  } catch { message += ' Local receipt unavailable. Do not resubmit.'; }
  return message;
}

if (typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope) {
  self.addEventListener('message', event => {
    const port = event.ports[0];
    const source = event.source && new URL(event.source.url);
    if (!port || source?.origin !== self.location.origin || !['/tools/apache2','/','/index.html'].includes(source.pathname)) return;
    event.waitUntil(deliver(event.data, () => port.postMessage({status:'sending'}))
      .catch(() => ({status:'unknown'}))
      .then(outcome => port.postMessage(outcome))
      .finally(() => port.close()));
  });
}
