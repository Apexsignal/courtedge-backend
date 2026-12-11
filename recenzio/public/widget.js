/* Plausio widget – vložení: <script async src="https://…/widget.js" data-key="KLÍČ"></script>
   Volitelně: data-layout="badge|list" (výchozí list), data-accent="#2563eb", data-theme="light|dark", data-staff="ID" (hodnocení jedné osoby). */
(function () {
  var s = document.currentScript || document.querySelector('script[data-key][src*="widget.js"]');
  if (!s) return;
  var key = s.getAttribute('data-key');
  if (!key) return;
  var origin = new URL(s.src).origin;
  var q = [];
  ['layout', 'accent', 'theme', 'staff'].forEach(function (k) { var v = s.getAttribute('data-' + k); if (v) q.push(k + '=' + encodeURIComponent(v)); });
  var f = document.createElement('iframe');
  f.src = origin + '/w/' + encodeURIComponent(key) + (q.length ? '?' + q.join('&') : '');
  f.title = 'Hodnocení zákazníků';
  f.loading = 'lazy';
  f.style.cssText = 'border:0;width:100%;max-width:720px;height:0;display:block;overflow:hidden';
  f.setAttribute('scrolling', 'no');
  s.parentNode.insertBefore(f, s.nextSibling);
  window.addEventListener('message', function (e) {
    if (e.source !== f.contentWindow || !e.data || e.data.type !== 'plausio-height') return;
    f.style.height = Math.max(0, Math.min(2000, Number(e.data.h) || 0)) + 'px';
  });
})();
