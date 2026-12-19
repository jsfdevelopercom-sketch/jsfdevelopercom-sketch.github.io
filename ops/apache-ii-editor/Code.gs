/**
 * Separate APACHE II records editor. Deploy for the hospital domain and
 * execute as the signed-in operator. No public append token grants deletion.
 */
function operator_() {
  const props = PropertiesService.getScriptProperties();
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const effective = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  const editors = (props.getProperty('EDITORS') || '').toLowerCase().split(',').map(s => s.trim());
  if (!email || email !== effective || !editors.includes(email)) throw Error('Editor access required.');
  return email;
}

function fingerprint_(fields) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(fields),
    Utilities.Charset.UTF_8).map(n => (n & 255).toString(16).padStart(2, '0')).join('');
}

function inspect_(request) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(request.month) ||
      !Number.isSafeInteger(request.row) || request.row < 2 ||
      !/^[a-f0-9]{64}$/.test(request.proof)) throw Error('Invalid selection.');
  const props = PropertiesService.getScriptProperties();
  const target = props.getProperty('SHEET_' + request.month);
  if (!target) throw Error('This month has no approved sheet.');
  const config = JSON.parse(target);
  const sheet = SpreadsheetApp.openById(config.book).getSheetByName(config.tab);
  if (!sheet || !Array.isArray(config.columns) || config.columns.length !== 9 ||
      new Set(config.columns).size !== 9 || request.row > sheet.getLastRow())
    throw Error('Check the configured sheet and row.');
  const width = sheet.getLastColumn();
  const headers = sheet.getRange(1,1,1,width).getDisplayValues()[0];
  const indexes = config.columns.map(name => {
    const i = headers.indexOf(name);
    if (!name || i < 0 || headers.lastIndexOf(name) !== i) throw Error('Column names have changed.');
    return i;
  });
  const cells = sheet.getRange(request.row,1,1,width).getDisplayValues()[0];
  const values = indexes.map(i => cells[i].trim());
  if (values.some(v=>!v)) throw Error('Incomplete row. Verify directly in Sheets.');
  if (fingerprint_(values) !== request.proof) throw Error('Row changed or formatted differently. Refresh records.');
  return {sheet, values, snapshot:fingerprint_([target, headers, cells])};
}

// Opening a URL never mutates a sheet. Bind a short-lived confirmation to
// this account and snapshot. Only the explicit confirmation can consume it.
function doGet(e) {
  const email=operator_();
  const request={month:e.parameter.month,row:Number(e.parameter.row),proof:e.parameter.proof};
  const {values,snapshot}=inspect_(request);
  const token=Utilities.getUuid();
  CacheService.getUserCache().put(token,JSON.stringify({email,request,snapshot}),180);
  const page=HtmlService.createTemplateFromFile('Confirm');
  page.token=token;
  page.info=[request.month,request.row,values[0],values[1],values[5],values[6]];
  return page.evaluate().addMetaTag('viewport','width=device-width, initial-scale=1')
    .setTitle('Confirm APACHE II deletion');
}

function deleteSelected(token,confirmed) {
  const email=operator_();
  if (confirmed!==true || !/^[a-f0-9-]{36}$/i.test(token)) throw Error('Confirm the selected entry.');
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw Error('Another edit is in progress.');
  try {
    const cache=CacheService.getUserCache();
    const pending=JSON.parse(cache.get(token) || 'null');
    if (!pending || pending.email !== email) throw Error('Confirmation expired.');
    cache.remove(token);
    const current=inspect_(pending.request);
    if (pending.snapshot !== current.snapshot) throw Error('Row changed.');
    current.sheet.deleteRow(pending.request.row);
    SpreadsheetApp.flush();
    return true;
  } finally { lock.releaseLock(); }
}
