// Lišta cookies. Měření (Google) se načte jen po výslovném souhlasu; volba se ukládá do localStorage (nezbytné).
(function () {
  var KEY = 'pl_cookie', cfg = window.PLAUSIO_CFG || {};
  var get = function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  var set = function (v) { try { localStorage.setItem(KEY, v); } catch (e) {} };
  var loaded = false;
  function loadTag() {
    if (loaded || !cfg.gtag) return; loaded = true;
    window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); };
    gtag('consent', 'default', { ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' });
    gtag('js', new Date()); gtag('config', cfg.gtag);
    var s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(cfg.gtag); document.head.appendChild(s);
  }
  // Událost se odešle jen při souhlasu
  window.plausioTrack = function (name) {
    if (get() !== 'yes' || !cfg.gtag || !window.gtag) return;
    gtag('event', name);
    if (name === 'sign_up' && cfg.adsLabel && /^AW-/i.test(cfg.gtag)) gtag('event', 'conversion', { send_to: cfg.gtag + '/' + cfg.adsLabel });
  };
  function ui() {
    if (document.getElementById('plcb')) return;
    var d = document.createElement('div'); d.id = 'plcb';
    d.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;max-width:620px;margin:0 auto;z-index:99999;background:#0b1f3a;color:#e2e8f0;border-radius:16px;padding:16px 18px;font:15px/1.5 Inter,system-ui,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,.4)';
    d.innerHTML = '<div style="margin-bottom:10px">Používáme jen nezbytné ukládání. S vaším souhlasem také měříme návštěvnost a registrace z reklam (Google). <a href="/soukromi" style="color:#9db4d6">Zásady</a></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap"><button id="plcbY" style="flex:1;min-width:150px;font:inherit;font-weight:600;border:0;border-radius:10px;padding:.65rem 1rem;background:#2563eb;color:#fff;cursor:pointer">Povolit měření</button>' +
      '<button id="plcbN" style="flex:1;min-width:150px;font:inherit;font-weight:600;border:1px solid #475d84;border-radius:10px;padding:.65rem 1rem;background:transparent;color:#fff;cursor:pointer">Jen nezbytné</button></div>';
    document.body.appendChild(d);
    d.querySelector('#plcbY').onclick = function () { set('yes'); d.remove(); loadTag(); };
    d.querySelector('#plcbN').onclick = function () { set('no'); d.remove(); };
  }
  window.plausioCookieSettings = function () { var o = document.getElementById('plcb'); if (o) o.remove(); ui(); };
  function init() {
    var c = get();
    if (c === 'yes') loadTag();
    else if (c !== 'no' && cfg.gtag) ui();   // lištu ukazujeme jen když měření vůbec existuje
    document.querySelectorAll('[data-cookie-settings]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); window.plausioCookieSettings(); }; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
