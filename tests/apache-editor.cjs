// Run the Apps Script confirmation flow in memory. No Google calls.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const vm=require('node:vm');
const headers=['UHID','Name','Age','Sex','Diagnosis','Date','Score','Estimate','Outcome'];
const values=['TEST-123','Example','50','Female','Test','10/02/2026','6','8.0','N'];
const rows=[headers.slice(),values.slice(),values.slice()];
let active='test@example.invalid', effective=active;
const mailbox=new Map(), deleted=[];
const props={EDITORS:active,'SHEET_2026-02':JSON.stringify({book:'test',tab:'Test',columns:headers})};
const sheet={
  getLastRow:()=>rows.length, getLastColumn:()=>rows[0].length,
  getRange:n=>({getDisplayValues:()=>[rows[n-1]]}),
  deleteRow(n){deleted.push(n);rows.splice(n-1,1);}
};
const context={
  Session:{getActiveUser:()=>({getEmail:()=>active}),getEffectiveUser:()=>({getEmail:()=>effective})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},
  SpreadsheetApp:{openById:id=>({getSheetByName:name=>id==='test'&&name==='Test'?sheet:null}),flush(){}},
  CacheService:{getUserCache:()=>({get:k=>mailbox.get(k),put:(k,v)=>mailbox.set(k,v),remove:k=>mailbox.delete(k)})},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  HtmlService:{createTemplateFromFile:()=>({evaluate(){return this},addMetaTag(){return this},setTitle(){return this}})},
  Utilities:{getUuid:crypto.randomUUID,Charset:{},DigestAlgorithm:{},
    computeDigest:(_,v)=>Array.from(crypto.createHash('sha256').update(v).digest())}
};
vm.runInNewContext(fs.readFileSync('ops/apache-ii-editor/Code.gs','utf8'),context);
const parameter={month:'2026-02',row:'2',proof:context.fingerprint_(values)};
const review=()=>context.doGet({parameter}).token;
active='other@example.invalid';
assert.throws(review,/access/);
active=effective;
assert.throws(()=>context.doGet({parameter:{...parameter,row:1}}),/selection/);
assert.throws(()=>context.doGet({parameter:{...parameter,proof:'a'.repeat(64)}}),/changed/);
const expired=review();
mailbox.clear();
assert.throws(()=>context.deleteSelected(expired,true),/expired/);
const stale=review();
rows[1][0]='DIFFERENT';
assert.throws(()=>context.deleteSelected(stale,true),/changed/);
rows[1][0]=values[0];
const token=review();
assert.throws(()=>context.deleteSelected(token,false),/Confirm/);
assert.deepEqual(deleted,[]);
assert.equal(context.deleteSelected(token,true),true);
assert.throws(()=>context.deleteSelected(token,true),/expired/);
assert.deepEqual(deleted,[2]);
console.log('PASS editor identity, row binding, expiry, stale row, explicit confirmation and replay protection');
