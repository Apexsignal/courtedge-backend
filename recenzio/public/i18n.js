/* Plausio i18n: čeština je zdrojový jazyk. Slovník D mapuje české znění na [sk, en, de, pl].
   Statický text stránky se přeloží sám (textové uzly, elementy s vnořeným HTML, placeholder/title/aria-label),
   dynamické texty jdou přes T('české znění {0}', hodnota). Chybějící překlad zůstane česky. */
(function () {
  var LANGS = ['cs', 'sk', 'en', 'de', 'pl'], IDX = { sk: 0, en: 1, de: 2, pl: 3 };
  var NAMES = { cs: 'Čeština', sk: 'Slovenčina', en: 'English', de: 'Deutsch', pl: 'Polski' };
  var LOC = { cs: 'cs-CZ', sk: 'sk-SK', en: 'en-GB', de: 'de-DE', pl: 'pl-PL' };
  var D = {}, lang = 'cs', explicit = false, busy = false;
  var norm = function (s) { return String(s).replace(/\s+/g, ' ').trim(); };
  function readExplicit() {
    var q = new URLSearchParams(location.search).get('lang');
    try { if (LANGS.indexOf(q) >= 0) localStorage.setItem('plausio_lang', q); var ls = localStorage.getItem('plausio_lang'); if (LANGS.indexOf(ls) >= 0) return ls; } catch (e) {}
    return null;
  }
  function browserLang() { var n = (navigator.language || 'cs').slice(0, 2).toLowerCase(); return LANGS.indexOf(n) >= 0 ? n : 'en'; }
  var ex = readExplicit(); explicit = !!ex; lang = ex || (window.PLAUSIO_LANG_HINT && LANGS.indexOf(window.PLAUSIO_LANG_HINT) >= 0 ? window.PLAUSIO_LANG_HINT : browserLang());
  function tr(cs) { if (lang === 'cs') return cs; var e = D[norm(cs)]; return e && e[IDX[lang]] ? e[IDX[lang]] : cs; }
  function T(cs) { var s = tr(cs), a = arguments; return s.replace(/\{(\d+)\}/g, function (m, i) { return a[+i + 1] !== undefined ? a[+i + 1] : m; }); }
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  function applyNode(n) {
    if (n.nodeType === 3) {
      if (n.__o === undefined) n.__o = n.nodeValue;
      var t = norm(n.__o); if (!t) return;
      var r = lang === 'cs' ? n.__o : tr(n.__o.trim());
      if (lang === 'cs' || r !== n.__o.trim()) { var lead = n.__o.match(/^\s*/)[0], trail = n.__o.match(/\s*$/)[0]; var nv = lang === 'cs' ? n.__o : lead + r + trail; if (n.nodeValue !== nv) n.nodeValue = nv; n.__t = n.nodeValue; }
      return;
    }
    if (n.nodeType !== 1) return;
    var tag = n.tagName; if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'SELECT' && false || n.hasAttribute('data-noi18n')) { if (tag === 'TEXTAREA') attrs(n); return; }
    attrs(n);
    if (n.children.length) {
      if (n.__oh === undefined) n.__oh = n.innerHTML;
      var key = norm(n.__oh), e = D[key];
      if (e) { var h = lang === 'cs' ? n.__oh : (e[IDX[lang]] || n.__oh); if (n.innerHTML !== h) n.innerHTML = h; n.__ihExpect = n.innerHTML; return; }
    }
    for (var c = n.firstChild; c; c = c.nextSibling) applyNode(c);
  }
  function attrs(n) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i]; if (!n.hasAttribute(a)) continue;
      var k = '__a_' + a; if (n[k] === undefined) n[k] = n.getAttribute(a);
      var v = lang === 'cs' ? n[k] : tr(n[k]); if (n.getAttribute(a) !== v) n.setAttribute(a, v); n['__av_' + a] = v;
    }
    if (n.tagName === 'INPUT' && (n.type === 'submit' || n.type === 'button')) { if (n.__v === undefined) n.__v = n.value; var vv = lang === 'cs' ? n.__v : tr(n.__v); if (n.value !== vv) n.value = vv; }
  }
  function applyAll() {
    busy = true;
    try { document.documentElement.lang = lang; var t = document.querySelector('title'); if (t && t.firstChild) applyNode(t.firstChild); if (document.body) applyNode(document.body);
      var md = document.querySelector('meta[name=description]'); if (md) { if (md.__d === undefined) md.__d = md.content; md.content = lang === 'cs' ? md.__d : tr(md.__d); } } finally { busy = false; }
  }
  var obs;
  function observe() {
    if (obs || !window.MutationObserver) return;
    obs = new MutationObserver(function (ms) {
      if (busy || lang === 'cs') return; busy = true;
      try { ms.forEach(function (m) {
        var t = m.target;
        if (m.type === 'characterData') { if (t.nodeValue === t.__t) return; t.__o = t.nodeValue; applyNode(t); }
        else if (m.type === 'attributes') { var an = m.attributeName; if (t.getAttribute(an) === t['__av_' + an]) return; t['__a_' + an] = t.getAttribute(an); attrs(t); }
        else { if (t.__ihExpect !== undefined && t.innerHTML === t.__ihExpect) return; t.__oh = undefined; t.__ihExpect = undefined; m.addedNodes.forEach(function (x) { if (x.nodeType === 3) x.__o = undefined; if (x.nodeType === 1) x.__oh = undefined; }); applyNode(t); }
      }); } finally { busy = false; }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  function switcher() {
    if (document.getElementById('i18nSw') || document.body.hasAttribute('data-noswitch')) return;
    var s = document.createElement('select'); s.id = 'i18nSw'; s.setAttribute('aria-label', 'Language'); s.setAttribute('data-noi18n', '');
    s.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:99999;font:600 .78rem system-ui,sans-serif;padding:.35rem .5rem;border-radius:9px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;opacity:.92;cursor:pointer;max-width:9.5rem';
    LANGS.forEach(function (l) { var o = document.createElement('option'); o.value = l; o.textContent = NAMES[l]; if (l === lang) o.selected = true; s.appendChild(o); });
    s.onchange = function () { try { localStorage.setItem('plausio_lang', s.value); } catch (e) {} var u = new URL(location.href); u.searchParams.delete('lang'); location.href = u.toString(); };
    var st = document.createElement('style'); st.textContent = '@media(max-width:600px){#i18nSw{position:static!important;display:block!important;margin:10px auto 14px!important;padding:.3rem .5rem!important;font-size:.75rem!important;opacity:.85!important;max-width:9rem!important}}'; document.head.appendChild(st);
    document.body.appendChild(s);
  }
  window.I18N = {
    langs: LANGS, get lang() { return lang; }, add: function (o) { for (var k in o) D[norm(k)] = o[k]; if (document.body) applyAll(); },
    // jazyk firmy: použije se, jen pokud si návštěvník jazyk sám nezvolil
    hint: function (l) { if (explicit || LANGS.indexOf(l) < 0 || l === lang) return; lang = l; var s = document.getElementById('i18nSw'); if (s) s.value = l; applyAll(); observe(); },
    apply: applyAll,
  };
  window.T = T; Object.defineProperty(window, 'LOCALE', { get: function () { return LOC[lang]; } });
  function init() { switcher(); applyAll(); observe(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 0); }); else setTimeout(init, 0);
})();
