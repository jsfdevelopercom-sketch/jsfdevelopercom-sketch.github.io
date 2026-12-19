/* Client-side provisioning only. No patient rows are kept in IndexedDB.
 * Browser activation does not grant the separate editor's deletion rights. */
const staffAccess = (() => {
  const decode = text => Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
  async function storage(operation, key) {
    const db = await new Promise((resolve,reject)=>{
      const request=indexedDB.open('apache-records-access',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('browser');
      request.onerror=request.onblocked=()=>reject(Error('storage'));
      request.onsuccess=()=>resolve(request.result);
    });
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('browser',operation==='get'?'readonly':'readwrite');
        const store=tx.objectStore('browser');
        const result=operation==='put'?store.put(key,'access'):store[operation]('access');
        tx.oncomplete=()=>resolve(result.result);
        tx.onabort=()=>reject(Error('storage'));
      });
    } finally { db.close(); }
  }
  async function unlock(grant) {
    const key=grant ? await crypto.subtle.importKey('raw',decode(grant),'AES-GCM',false,['decrypt'])
      : await storage('get');
    if(!key)return null;
    const bytes=decode(apacheEnvelope);
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),
      additionalData:new TextEncoder().encode('apache-records-v1')},key,bytes.slice(12));
    if(grant)await storage('put',key);
    return new TextDecoder().decode(raw);
  }
  return {unlock,forget:()=>storage('delete')};
})();
