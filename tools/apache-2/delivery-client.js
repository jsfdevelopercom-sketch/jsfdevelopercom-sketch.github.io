/* Shared by the home calculator and /tools/apache2. Only pre-write read
 * failures may fall back to the iframe. Never replay an uncertain write. */
const submitAdmission = (() => {
  let registration;
  const workerURL = '/tools/apache-2/delivery.js?v=12';
  if (window === top && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(workerURL, {updateViaCache:'none'})
      .then(reg => { registration = reg; })
      .catch(() => {}); // Restricted browsers use a single keepalive request.
  }
  function dispatch(worker, job, sending) {
    return new Promise((resolve, reject) => {
      const {port1,port2} = new MessageChannel();
      // A lost worker response is ambiguous. Never fall through to another POST.
      function finish(result) {
        clearTimeout(timer);
        port1.close();
        resolve(result);
      }
      const timer = setTimeout(() => finish({status:'unknown'}), 180000);
      port1.onmessage = e => e.data.status === 'sending' ? sending() : finish(e.data);
      try { worker.postMessage(job, [port2]); }
      catch (error) { clearTimeout(timer); port1.close(); reject(error); }
    });
  }

  return async (job, sending, app) => {
    for (;;) {
      const worker = registration?.active;
      // A previous service worker can remain active during an upgrade.
      // Never hand the job to a version that lacks the last-two check.
      const ready = worker?.state === 'activated' && worker.scriptURL === new URL(workerURL,location.origin).href;
      let outcome = await (ready ? dispatch(worker,job,sending) : deliver(job,sending));
      if (outcome.status === 'check') {
        outcome = await deliver(job,sending,(url,query) => app.bridgeGet(url,query,{hardTimeoutMs:60000}));
      }
      if (outcome.status !== 'review') return outcome;
      if (!confirm('This hospital ID has a different admission date on file. Is this a separate admission?'))
        return {status:'stopped',message:'No entry sent. Check the admission before continuing.'};
      // Repeat both reads after time spent in the confirmation dialog.
      job = {...job,approved:true};
    }
  };
})();
