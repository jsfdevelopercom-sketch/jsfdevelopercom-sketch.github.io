/* Resolve only catalogued addresses. The public URL uses the tool name,
 * while the embedded service continues to receive its original route. */
(async () => {
  'use strict';
  document.documentElement.lang = 'en';
  const origin = 'https://p01--web-preview--mc8f4fqj6c2m.code.run';
  const {publicPaths} = await import('/tool-addresses.js');
  const path = location.pathname.replace(/(?:\/|\.html)$/, '');
  const route = publicPaths.has(path) ? path :
    [...publicPaths].find(([, publicPath]) => publicPath === path)?.[0];
  if (!route) return;
  history.replaceState(history.state, '', publicPaths.get(route));
  const frame = document.createElement('iframe');
  frame.title = document.title;
  frame.addEventListener('load', () =>
    frame.contentWindow.postMessage({type:'SILICONDOCTOR_HOST_READY_V1'}, origin));
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.origin !== origin ||
        event.data?.type !== 'SILICONDOCTOR_TOOL_ROUTE_V1') return;
    const next = publicPaths.get(event.data.path);
    if (next) history.replaceState(history.state, '', next);
  });
  frame.src = origin + route;
  document.getElementById('tool-page').append(frame);
})();
