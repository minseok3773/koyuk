// The preview runs at an opaque origin. Never grant allow-same-origin here.
window.EduPreview = (() => {
  'use strict';

  // Serialized into the frame so this function has no access to the admin page.
  function setupPreview() {
    const data = new Map();
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: key => data.get(String(key)) ?? null,
        setItem: (key, value) => data.set(String(key), String(value)),
        removeItem: key => data.delete(String(key)),
        clear: () => data.clear()
      }
    });

    const disabled = '#filesave, #save, #print, #installApp';
    document.addEventListener('DOMContentLoaded', () => {
      document.querySelectorAll(disabled).forEach(button => {
        button.disabled = true;
        // The filter code can re-enable the CSV button after a search.
        button.setAttribute('aria-disabled', 'true');
        button.title = '미리보기에서는 사용할 수 없습니다.';
      });
      document.querySelectorAll('a[href]').forEach(a => {
        a.title = a.href;
        a.removeAttribute('href');
      });
      document.querySelector('#myname')?.setAttribute('autocomplete', 'off');
    });
    for (const type of ['click', 'auxclick']) {
      window.addEventListener(type, event => {
        if (!event.target.closest('a, ' + disabled)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }, true);
    }
  }

  function show(iframe, html) {
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('credentialless', '');
    iframe.referrerPolicy = 'no-referrer';
    // Omit PWA links so a normal preview generates no blocked network requests.
    const content = html.replace(/<link\s+rel="(?:manifest|apple-touch-icon|icon)"[^>]*>/gi, '');
    // Start the document with the policy so it applies before any candidate markup.
    iframe.srcdoc = `<!doctype html><html lang="ko"><head>
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
      <meta http-equiv="X-DNS-Prefetch-Control" content="off">
      <meta name="referrer" content="no-referrer">
      <style>button[aria-disabled="true"] { opacity: .5; cursor: default }</style>
      <script>(${setupPreview.toString()})();</script>
      ${content}`;
  }
  return {show};
})();
