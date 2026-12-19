/**
 * Use in the existing APACHE II receiver after authentication and validation.
 * sheet is the server-selected monthly tab. columns are 1-based. append is
 * the existing single synchronous append operation, returning its receipt.
 * Do not expose a new public handler or accept sheet/columns from the client.
 */
function withAdmissionGuard_(sheet, sheetRow, columns, append) {
  const id = value => String(value == null ? '' : value).trim().toUpperCase();
  const date = value => {
    if (value instanceof Date)
      return Utilities.formatDate(value, sheet.getParent().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
    const iso = String(value).trim().replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
      (_,d,m,y) => y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw Error('Unrecognized admission date');
    return iso;
  };
  if (!Array.isArray(sheetRow) || sheetRow.length !== 9 || !id(sheetRow[0]) ||
      !columns || ![columns.uhid,columns.admitDate].every(n=>Number.isInteger(n)&&n>0) ||
      columns.uhid === columns.admitDate || typeof append !== 'function')
    throw Error('Invalid admission or mapping');
  const target = id(sheetRow[0]), day = date(sheetRow[5]);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return {ok:false,error:'Writer busy'};
  try {
    const last = sheet.getLastRow();
    if (last < 1 || Math.max(columns.uhid,columns.admitDate)>sheet.getLastColumn())
      throw Error('Missing sheet header or mapping');
    if (last > 1) {
      const ids = sheet.getRange(2,columns.uhid,last-1,1).getDisplayValues();
      const dates = sheet.getRange(2,columns.admitDate,last-1,1).getValues();
      // Check newest first, including the previous two and older admissions.
      for (let i=ids.length-1; i>=0; i--) {
        if (id(ids[i][0]) === target && date(dates[i][0]) === day)
          return {ok:false,duplicate:true,tag:'duplicate_entry',rowNumber:i+2};
      }
    }
    const receipt = append();
    SpreadsheetApp.flush();
    return receipt;
  } finally {
    lock.releaseLock();
  }
}
