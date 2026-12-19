const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let held=false, flushes=0, writes=0;
const lock={
  tryLock(){if(held)return false;held=true;return true;},
  releaseLock(){assert(held);held=false;}
};
const ctx={LockService:{getScriptLock:()=>lock},SpreadsheetApp:{flush(){assert(held);flushes++;}}};
vm.runInNewContext(fs.readFileSync('ops/apache-ii-writer/AdmissionGuard.gs','utf8'),ctx);
const rows=[['UHID','Admitted']];
const sheet={
  getLastRow(){assert(held);return rows.length;},
  getLastColumn(){return 2;},
  getRange(start,col,n){
    assert(held);
    const values=()=>rows.slice(start-1,start-1+n).map(r=>[r[col-1]]);
    return {getDisplayValues:values,getValues:values};
  }
};
function guarded(id,day,append){
  const row=[id,'Test',30,'Female','Test',day,2,4,'N'];
  return ctx.withAdmissionGuard_(sheet,row,{uhid:1,admitDate:2},append||(()=>{
    assert(held);writes++;rows.push([id,day]);return {ok:true};
  }));
}
const d='2026-12-01';
assert(guarded('A',d,()=>{
  assert(!guarded('A',d).ok);
  writes++;rows.push(['A','1/12/2026']);return {ok:true};
}).ok);
assert(guarded(' a ',d).duplicate);
assert(guarded('B',d).ok);
assert(guarded('A',d).duplicate);
assert(guarded('A','2026-12-02').ok);
assert(guarded('A',d).duplicate);
assert.throws(()=>guarded('C',d,()=>{throw Error('stopped');}));
assert(!held);assert.equal(writes,3);assert.equal(flushes,writes);
console.log('PASS Apps Script helper on mock Sheets: concurrent request, repeat, older admission, different date and lock release');
