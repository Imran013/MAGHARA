/* MAĞARA mockups, revision 2 (MG-023): shared vanilla JS. No dependencies, no network.
   1) Injects the SVG sprite (icons, product silhouettes, the cave-A wordmark glyph) so pages work from file:// without duplication.
      Load this file with a plain <script src="site.js"></script> as the first element inside <body>.
   2) Hydrates product-card media (wallet that opens, image frames) and gift-box objects (lid that lifts) from data attributes.
      In production these are components; here a template keeps the HTML short.
   3) Pointer behaviour: window parallax (data-parallax), frame scrubbing, "peek" replay on touch devices.
      All of it is skipped under prefers-reduced-motion. Add ?still to any URL to freeze all motion (screenshots).
   4) Small state demos: mobile nav, sheets/drawers, gift-box add-ons, builder. Mockup behaviour only. */
(function () {
  'use strict';

  var root = document.documentElement;
  root.classList.add('js');
  if (/[?&]still(\b|=|&|$)/.test(location.search)) root.classList.add('still');
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var STILL = root.classList.contains('still');
  var CAN_HOVER = window.matchMedia && window.matchMedia('(hover: hover)').matches;

  var SPRITE =
    '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">' +
    '<symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></symbol>' +
    '<symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/></symbol>' +
    '<symbol id="i-bag" viewBox="0 0 24 24"><path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></symbol>' +
    '<symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></symbol>' +
    '<symbol id="i-close" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19"/></symbol>' +
    '<symbol id="i-down" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></symbol>' +
    '<symbol id="i-up" viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></symbol>' +
    '<symbol id="i-right" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></symbol>' +
    '<symbol id="i-left" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></symbol>' +
    '<symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>' +
    '<symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>' +
    '<symbol id="i-filter" viewBox="0 0 24 24"><path d="M4 7h16M7 12h10M10 17h4"/></symbol>' +
    '<symbol id="i-check" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></symbol>' +
    '<symbol id="i-truck" viewBox="0 0 24 24"><path d="M2 6h12v10H2zM14 9h4l4 4v3h-8"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></symbol>' +
    /* product silhouettes: body colour comes from currentColor */
    /* cave-A glyph for the wordmark: triangle body with a triangular mouth cut out, ember inside. Body = currentColor, ember = --wm-ember */
    '<symbol id="wm-a" viewBox="0 0 104 100"><path fill="currentColor" fill-rule="evenodd" d="M0 100L26 0H78L104 100ZM24 100L52 30L80 100Z"/><path style="fill:var(--wm-ember,#e5523f)" d="M36 100L52 52L68 100Z"/></symbol>' +
    '<symbol id="s-wallet" viewBox="0 0 120 160"><rect x="16" y="46" width="88" height="68" fill="currentColor" stroke="#7b7268" stroke-width="1.2"/><path d="M16 66h88" stroke="#aca59b" stroke-width="1.5"/><rect x="23" y="53" width="74" height="54" fill="none" stroke="#fff" stroke-opacity=".22" stroke-dasharray="3 3"/><rect x="90" y="78" width="14" height="14" fill="#aca59b"/></symbol>' +
    '<symbol id="s-belt" viewBox="0 0 120 160"><circle cx="60" cy="88" r="38" fill="none" stroke="currentColor" stroke-width="12"/><circle cx="60" cy="88" r="38" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="1.5" stroke-dasharray="3 4"/><rect x="44" y="36" width="32" height="26" fill="none" stroke="#a7a39d" stroke-width="4"/><path d="M60 42v14" stroke="#a7a39d" stroke-width="3"/></symbol>' +
    '<symbol id="s-watch" viewBox="0 0 120 160"><rect x="46" y="14" width="28" height="132" fill="currentColor"/><circle cx="60" cy="80" r="32" fill="#1c1a19" stroke="#a7a39d" stroke-width="3"/><circle cx="60" cy="80" r="24" fill="#ecebe8"/><path d="M60 80V63M60 80l11 7M60 58v3M60 99v3M38 80h3M79 80h3" stroke="#121110" stroke-width="2.5" fill="none"/></symbol>' +
    '<symbol id="s-bag" viewBox="0 0 120 160"><path d="M24 62h72l8 82H16z" fill="currentColor"/><path d="M42 62V50a18 18 0 0 1 36 0v12" fill="none" stroke="currentColor" stroke-width="6"/><path d="M24 88h72" stroke="#fff" stroke-opacity=".2" stroke-width="2"/><rect x="52" y="80" width="16" height="14" fill="none" stroke="#a7a39d" stroke-width="3"/></symbol>' +
    '<symbol id="s-perfume" viewBox="0 0 120 160"><rect x="34" y="76" width="52" height="62" fill="currentColor"/><rect x="52" y="62" width="16" height="14" fill="#2a2725"/><rect x="45" y="38" width="30" height="24" fill="#a7a39d"/><rect x="43" y="98" width="34" height="22" fill="#ecebe8"/><path d="M48 106h24M48 112h14" stroke="#121110" stroke-width="2"/></symbol>' +
    '<symbol id="s-bottle" viewBox="0 0 120 160"><path d="M50 14h20v34l14 22v76H36V70l14-22z" fill="currentColor"/><rect x="42" y="92" width="36" height="34" fill="#ecebe8"/><path d="M48 104h24M48 112h14" stroke="#121110" stroke-width="2"/></symbol>' +
    '<symbol id="s-cigar" viewBox="0 0 120 160"><rect x="12" y="52" width="96" height="66" fill="currentColor" stroke="#7b7268" stroke-width="1.2"/><rect x="20" y="60" width="80" height="10" rx="5" fill="#a58d6a"/><rect x="20" y="76" width="80" height="10" rx="5" fill="#a58d6a"/><rect x="20" y="92" width="80" height="10" rx="5" fill="#a58d6a"/></symbol>' +
    '<symbol id="s-box" viewBox="0 0 120 160"><rect x="14" y="86" width="92" height="52" style="fill:var(--bx-body,#121110)"/><rect x="10" y="66" width="100" height="24" style="fill:var(--bx-lid,#1c1a19)"/><rect x="55" y="66" width="10" height="72" style="fill:var(--bx-band,#2a2725)"/><rect x="10" y="66" width="100" height="2" fill="#fff" fill-opacity=".14"/></symbol>' +
    '</svg>';

  if (document.body) { document.body.insertAdjacentHTML('afterbegin', SPRITE); }

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function money(n) { return n.toFixed(2).replace('.', ',') + ' ₼'; }
  function icon(id) { return '<svg class="i" aria-hidden="true"><use href="#' + id + '"/></svg>'; }

  document.addEventListener('DOMContentLoaded', function () {
    hydrate(); initParallax(); initScrub(); initPeek();
    initNav(); initSheets(); initChips(); initGiftBox(); initFilters(); initAge(); initBuilder(); initLang();
  });

  /* ---------- filter UI shared by listing + builder: brand search, price presets (MG-031) ---------- */
  function initFilters() {
    var q = $('#brand-q');
    if (q) q.addEventListener('input', function () {
      var v = q.value.trim().toLowerCase(), shown = 0;
      $$('.brand-list .check').forEach(function (l) {
        var hit = $('.grow', l).textContent.toLowerCase().indexOf(v) !== -1; l.hidden = !hit; if (hit) shown++;
      });
      var none = $('.brand-none'); if (none) none.hidden = shown > 0;
    });
    $$('.preset').forEach(function (b) {
      b.addEventListener('click', function () {
        var body = b.closest('.fgroup-body'), ins = $$('.price-row input', body), was = b.getAttribute('aria-pressed') === 'true';
        $$('.preset', body).forEach(function (p) { p.setAttribute('aria-pressed', 'false'); });
        ins[0].value = was ? '' : (b.getAttribute('data-min') || ''); ins[1].value = was ? '' : (b.getAttribute('data-max') || '');
        ins.forEach(function (i) { i.dispatchEvent(new Event('input', { bubbles: true })); });
        b.setAttribute('aria-pressed', String(!was));
      });
    });
    $$('.price-row input').forEach(function (i) {
      i.addEventListener('input', function (e) {
        if (e.isTrusted) $$('.preset', i.closest('.fgroup-body')).forEach(function (p) { p.setAttribute('aria-pressed', 'false'); });
      });
    });
  }

  /* ---------- 18+ confirmation (one-time per session in this mockup; production storage is decided by the architect) ---------- */
  var AGE_KEY = 'mg-age18';
  function ageOk() { try { return sessionStorage.getItem(AGE_KEY) === '1'; } catch (e) { return false; } }
  function askAge(onYes, onNo) {
    var d = $('#age-dlg');
    if (!d) {
      document.body.insertAdjacentHTML('beforeend',
        '<dialog class="dlg" id="age-dlg" aria-labelledby="age-t" aria-describedby="age-d"><h2 id="age-t">Yaş təsdiqi</h2>' +
        '<p id="age-d">Bu kateqoriyadakı məhsullar yalnız 18 yaşı tamam olanlar üçündür. 18 yaşınız tamamdırmı?</p>' +
        '<div class="dlg-act"><button class="btn btn--line" type="button" id="age-no" autofocus>Xeyr, geri qayıt</button><button class="btn btn--ink" type="button" id="age-yes">Bəli, 18 yaşım tamamdır</button></div></dialog>');
      d = $('#age-dlg');
      $('#age-no').addEventListener('click', function () { d.close('no'); });
      $('#age-yes').addEventListener('click', function () { d.close('yes'); });
    }
    d.onclose = function () {
      if (d.returnValue === 'yes') { try { sessionStorage.setItem(AGE_KEY, '1'); } catch (e) { /* mockup only */ } if (onYes) onYes(); }
      else if (onNo) onNo();
      d.returnValue = '';
    };
    if (d.showModal) d.showModal();
  }
  function initAge() {
    $$('a[data-age]').forEach(function (a) {
      a.addEventListener('click', function (e) { if (ageOk()) return; e.preventDefault(); askAge(function () { location.href = a.href; }); });
    });
  }

  /* ---------- language switcher preview: ?lang=en swaps key labels for ~30% longer English strings to stress the layout (design check only) ---------- */
  var EN = {
    'Hədiyyələr': 'Single gifts', 'Hədiyyə qutuları': 'Ready-made gift boxes', 'Qutunu yarat': 'Build your own box', 'Hədiyyə tap': 'Find the right gift',
    'Filtrlər': 'Filters', 'Təmizlə': 'Clear all filters', 'Hamısını təmizlə': 'Clear all filters', 'Brend': 'Brand', 'Qiymət': 'Price', 'Material': 'Material', 'Rəng': 'Colour',
    'Stok': 'Availability', 'Min, ₼': 'Lowest price, ₼', 'Maks, ₼': 'Highest price, ₼', 'Sırala': 'Sort by', 'Daha çox göstər': 'Show more results', 'Əlavə et': 'Add to the box',
    'Hamısı': 'All categories', 'Cüzdanlar': 'Wallets', 'Kəmərlər': 'Belts', 'Saatlar': 'Watches', 'Çantalar': 'Bags', 'İçkilər': 'Drinks', 'Siqarlar': 'Cigars',
    'Aksesuarlar': 'Accessories', 'Qulluq': 'Grooming and care', 'Alış-veriş': 'Shop', 'Kömək': 'Help', 'Qutuma bax': 'View my box', 'Səbətə at': 'Add to the basket',
    'Nəticələri göstər (24)': 'Show all 24 results', 'Kateqoriyalar': 'Categories', 'Ana səhifə': 'Home', 'Məhsullar': 'Products', 'Brend axtar': 'Search brands',
    'Bütün qutuları göstər': 'Show every gift box', 'Qutuya bax': 'View this gift box'
  };
  function initLang() {
    if (!/[?&]lang=en(&|$)/.test(location.search)) return;
    root.lang = 'en';
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, list = [];
    while ((n = w.nextNode())) list.push(n);
    list.forEach(function (t) {
      var s = t.nodeValue.trim();
      if (EN[s] && !(t.parentNode && /^(SCRIPT|STYLE)$/.test(t.parentNode.nodeName))) t.nodeValue = t.nodeValue.replace(s, EN[s]);
    });
    $$('.lang a').forEach(function (a) { a.setAttribute('aria-current', String(a.getAttribute('lang') === 'en')); if (a.getAttribute('aria-current') === 'false') a.removeAttribute('aria-current'); });
    $$('[placeholder]').forEach(function (i) { var p = i.getAttribute('placeholder'); if (EN[p]) i.setAttribute('placeholder', EN[p]); });
  }

  /* ---------- hydration: product media + gift box objects ---------- */
  var TONES = {
    bone:  { body: '#2d2825', trim: '#6a625a' },
    brown: { body: '#8a5a3c', trim: '#b98760' },
    slate: { body: '#566268', trim: '#8b979c' },
    green: { body: '#46644f', trim: '#7a9a83' },
    sand:  { body: '#a58d6a', trim: '#d1bb94' }
  };
  function walletHTML(tone) {
    var t = TONES[tone] || TONES.bone;
    return '<div class="wallet" style="--w-body:' + t.body + ';--w-trim:' + t.trim + '" aria-hidden="true">' +
      '<i class="w-in"></i><i class="w-bill"></i><i class="w-card c1"></i><i class="w-card c2"></i><i class="w-card c3"></i><i class="w-pocket"></i>' +
      '<b class="w-cover"><i class="w-face w-out"></i><i class="w-face w-lining"></i></b></div>';
  }
  function framesHTML(art, tone) {
    var f = '<div class="frame"><svg class="art art--' + tone + '" aria-hidden="true"><use href="#' + art + '"/></svg></div>';
    return '<div class="frames">' + f + f + f + '<span class="ticks" aria-hidden="true"><i></i><i></i><i></i></span></div>';
  }
  function boxHTML() {
    return '<svg class="gbox" viewBox="0 0 120 130" aria-hidden="true" focusable="false">' +
      '<g class="gb-items">' +
        '<rect class="gi gi1" x="24" y="70" width="32" height="36" fill="#8a5a3c" stroke="#b98760" stroke-width="1"/>' +
        '<g class="gi gi2"><circle cx="78" cy="86" r="13" fill="#25211e" stroke="#aca59b" stroke-width="2"/><circle cx="78" cy="86" r="8" fill="#ece7e0"/></g>' +
        '<rect class="gi gi3" x="90" y="68" width="14" height="28" fill="#aca59b"/>' +
      '</g>' +
      '<rect class="gb-body" x="14" y="86" width="92" height="40"/><rect class="gb-band" x="55" y="86" width="10" height="40"/>' +
      '<g class="gb-lid"><rect x="10" y="62" width="100" height="26"/><rect class="gb-band" x="55" y="62" width="10" height="26"/></g>' +
      '</svg>';
  }
  function hydrate() {
    $$('.p-card[data-reveal]').forEach(function (card) {
      var m = $('[data-media]', card); if (!m) return;
      var tone = card.getAttribute('data-tone') || 'bone', art = card.getAttribute('data-art') || 's-wallet', kind = card.getAttribute('data-reveal');
      var inner = kind === 'open' ? walletHTML(tone)
        : kind === 'frames' ? framesHTML(art, tone)
        : '<svg class="art art--' + tone + '" aria-hidden="true"><use href="#' + art + '"/></svg>';
      m.innerHTML = '<div class="win-in">' + inner + '</div>';
    });
    $$('[data-obj="box"]').forEach(function (el) { el.innerHTML = boxHTML(); });
  }

  /* ---------- pointer parallax for cave windows (transform only, rAF-throttled) ---------- */
  function initParallax() {
    if (REDUCED || STILL || !CAN_HOVER) return;
    $$('[data-parallax]').forEach(function (el) {
      var raf = 0, nx = 0, ny = 0;
      function apply() { raf = 0; el.style.setProperty('--px', nx.toFixed(3)); el.style.setProperty('--py', ny.toFixed(3)); }
      el.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'touch') return;
        var r = el.getBoundingClientRect();
        nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - .5) * 2));
        ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - .5) * 2));
        if (!raf) raf = requestAnimationFrame(apply);
      });
      el.addEventListener('pointerleave', function () { nx = 0; ny = 0; if (!raf) raf = requestAnimationFrame(apply); });
    });
  }

  /* ---------- image-frame scrubbing: pointer x selects the frame ---------- */
  function initScrub() {
    if (REDUCED || STILL) return;
    $$('.p-card[data-reveal="frames"]').forEach(function (card) {
      var media = $('.media', card), frames = $('.frames', card); if (!media || !frames) return;
      var n = $$('.frame', frames).length;
      media.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'touch') return;
        var r = media.getBoundingClientRect();
        var i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - r.left) / r.width * n)));
        frames.setAttribute('data-i', String(i));
      });
      media.addEventListener('pointerleave', function () { frames.removeAttribute('data-i'); });
    });
  }

  /* ---------- touch devices: reveal plays once when the card is scrolled into view ---------- */
  function initPeek() {
    if (REDUCED || STILL || CAN_HOVER || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        en.target.classList.add('is-peek');
        setTimeout(function () { en.target.classList.remove('is-peek'); }, 2200);
      });
    }, { threshold: 0.7 });
    $$('.p-card[data-reveal], .box-card').forEach(function (c) { io.observe(c); });
  }

  /* ---------- mobile nav ---------- */
  function initNav() {
    var btn = $('[data-menu]'), nav = $('#mnav');
    if (!btn || !nav) return;
    btn.addEventListener('click', function () {
      var open = nav.hasAttribute('hidden');
      if (open) nav.removeAttribute('hidden'); else nav.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', String(open));
      btn.querySelector('use').setAttribute('href', open ? '#i-close' : '#i-menu');
      btn.setAttribute('aria-label', open ? 'Menyunu bağla' : 'Menyunu aç');
    });
  }

  /* ---------- sheets (filters, builder stage) ---------- */
  var lastOpener = null;
  function setSheet(sheet, open, opener) {
    var scrim = $('.scrim');
    sheet.classList.toggle('is-open', open);
    if (scrim) scrim.classList.toggle('is-open', open);
    if (open) {
      lastOpener = opener || null;
      if (opener) opener.setAttribute('aria-expanded', 'true');
      var f = $('[data-close]', sheet); if (f) f.focus();
    } else {
      $$('[data-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
      if (lastOpener) lastOpener.focus();
    }
  }
  function initSheets() {
    $$('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () { var s = $(b.getAttribute('data-open')); if (s) setSheet(s, true, b); });
    });
    $$('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { var s = b.closest('.sheet'); if (s) setSheet(s, false); });
    });
    var scrim = $('.scrim');
    if (scrim) scrim.addEventListener('click', function () { $$('.sheet.is-open').forEach(function (s) { setSheet(s, false); }); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') $$('.sheet.is-open').forEach(function (s) { setSheet(s, false); });
    });
  }

  /* ---------- removable filter chips ---------- */
  function initChips() {
    $$('.chips .chip').forEach(function (c) { c.addEventListener('click', function () { c.remove(); }); });
    var clr = $('[data-clear-chips]');
    if (clr) clr.addEventListener('click', function () { $$('.chips .chip').forEach(function (c) { c.remove(); }); clr.remove(); });
  }

  /* ---------- gift box detail ---------- */
  function initGiftBox() {
    var gb = $('#gb'); if (!gb) return;
    var views = $$('.gb-view');
    $$('input[name="view"]').forEach(function (r) {
      r.addEventListener('change', function () {
        views.forEach(function (v) { var on = v.getAttribute('data-view') === r.value; v.classList.toggle('is-on', on); v.setAttribute('aria-hidden', String(!on)); });
      });
    });
    var ta = $('#card-text'), ct = $('#card-count');
    if (ta) ta.addEventListener('input', function () { ct.textContent = ta.value.length + ' / 200'; });
    var wrap = $('#addon-wrap'), total = $('#total'), base = 129;
    function upd() { var t = base + (wrap.checked ? 5 : 0); total.textContent = money(t); var b = $('#bar-total'); if (b) b.textContent = money(t); }
    wrap.addEventListener('change', upd);
    var cartCount = $('.hdr-actions .count');
    $$('[data-addcart]').forEach(function (b) {
      b.addEventListener('click', function () {
        var old = b.getAttribute('data-label') || b.textContent.trim();
        b.setAttribute('data-label', old);
        b.classList.add('is-done'); b.innerHTML = icon('i-check') + 'Əlavə olundu';
        if (cartCount) cartCount.textContent = String(parseInt(cartCount.textContent, 10) + 1);
        setTimeout(function () { b.classList.remove('is-done'); b.textContent = old; }, 2400);
      });
    });
    var bar = $('#buybar'), panel = $('#buy');
    if (bar && panel && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (en) {
        var e = en[0]; bar.classList.toggle('is-visible', !e.isIntersecting && e.boundingClientRect.top < 0);
      }).observe(panel);
    }
  }

  /* ---------- builder ---------- */
  function initBuilder() {
    var root = $('#builder'); if (!root) return;
    var cap = 5, boxName = 'Orta qutu', boxDims = '32 × 24 × 10 sm', boxPrice = 39;
    var order = [], items = {};
    /* sample catalogue: the category list is open and data-driven; brand names are invented */
    var AGE = { 'İçkilər': 1, 'Siqarlar': 1 };
    var P = [
      ['kartlik', 'Cüzdanlar', 'Qara dəri kartlıq', 'Nordal', 1, 38, 9, 's-wallet', 'bone'], ['uzun', 'Cüzdanlar', 'Uzun dəri cüzdan', 'Karvan', 2, 64, 5, 's-wallet', 'brown'],
      ['kemer', 'Kəmərlər', 'Hörmə dəri kəmər', 'Karvan', 2, 42, 8, 's-belt', 'brown'], ['kemer2', 'Kəmərlər', 'Klassik dəri kəmər', 'Nordal', 2, 58, 6, 's-belt', 'bone'],
      ['saat', 'Saatlar', 'Klassik qol saatı', 'Aran', 1, 54, 7, 's-watch', 'slate'], ['mexsaat', 'Saatlar', 'Mexaniki saat', 'Qala', 1, 180, 0, 's-watch', 'sand'],
      ['canta', 'Çantalar', 'Dəri sənəd çantası', 'Qala', 3, 148, 3, 's-bag', 'green'], ['canta2', 'Çantalar', 'Kiçik çiyin çantası', 'Aran', 2, 96, 4, 's-bag', 'brown'],
      ['konyak', 'İçkilər', 'Konyak, 0,5 l', 'Alov', 1, 96, 6, 's-bottle', 'slate'], ['sarab', 'İçkilər', 'Qırmızı şərab, 0,75 l', 'Tağ', 1, 42, 10, 's-bottle', 'brown'],
      ['likor', 'İçkilər', 'Likör, 0,5 l', 'Zirvə', 1, 58, 4, 's-bottle', 'green'],
      ['siqar1', 'Siqarlar', 'Siqar dəsti, 5 ədəd', 'Duman', 2, 64, 7, 's-cigar', 'bone'], ['siqar2', 'Siqarlar', 'Siqar qutusu, 10 ədəd', 'Kaldera', 3, 118, 5, 's-cigar', 'brown'],
      ['siqar3', 'Siqarlar', 'Siqar kəsən', 'Duman', 1, 36, 12, 's-cigar', 'slate'], ['siqar4', 'Siqarlar', 'Siqar külqabı', 'Kaldera', 2, 72, 6, 's-cigar', 'sand'],
      ['acar', 'Aksesuarlar', 'Dəri açar qabı', 'Nordal', 1, 18, 20, 's-wallet', 'green'], ['sanc', 'Aksesuarlar', 'Qalstuk sancağı', 'Aran', 1, 26, 9, 's-belt', 'slate'],
      ['etir50', 'Qulluq', 'Ətir, 50 ml', 'Aran', 1, 85, 12, 's-perfume', 'slate'], ['etirdest', 'Qulluq', 'Ətir dəsti', 'Qala', 3, 120, 4, 's-perfume', 'sand'],
      ['saqqal', 'Qulluq', 'Saqqal qulluğu dəsti', 'Karvan', 2, 48, 8, 's-perfume', 'bone']
    ];
    $('#pk-list').innerHTML = P.map(function (p) {
      return '<li class="pk-row" data-id="' + p[0] + '" data-cat="' + p[1] + '" data-name="' + p[2] + '" data-brand="' + p[3] + '" data-size="' + p[4] + '" data-price="' + p[5] + '" data-stock="' + p[6] + '">' +
        '<span class="thumb"><svg class="art art--' + p[8] + '" aria-hidden="true"><use href="#' + p[7] + '"/></svg></span>' +
        '<div class="info"><strong>' + p[2] + (AGE[p[1]] ? '<span class="age">18+</span>' : '') + '</strong><span>' + p[3] + ' · ' + money(p[5]) + ' · ' + p[4] + ' yer</span></div>' +
        '<div class="act"><button class="btn btn--ink" type="button" data-add>Əlavə et</button>' +
        '<div class="stepper" hidden><button type="button" data-dec aria-label="Azalt: ' + p[2] + '">' + icon('i-minus') + '</button><output>1</output><button type="button" data-inc aria-label="Artır: ' + p[2] + '">' + icon('i-plus') + '</button></div>' +
        '<span class="why"></span></div></li>';
    }).join('');
    var rows = $$('.pk-row'), live = $('#live'), msg = $('#msg');
    var strataItems = $('#strata-items');

    function used() { return order.reduce(function (s, id) { return s + items[id].size * items[id].qty; }, 0); }
    function say(t, err) { msg.textContent = t; msg.classList.toggle('is-err', !!err); live.textContent = t; }
    function rowOf(id) { return rows.filter(function (r) { return r.getAttribute('data-id') === id; })[0]; }

    function add(id, silent) {
      var r = rowOf(id), size = +r.getAttribute('data-size');
      if (+r.getAttribute('data-stock') === 0) return;
      if (used() + size > cap) { say('Qutuda kifayət qədər yer yoxdur.', true); return; }
      if (items[id]) { items[id].qty++; }
      else {
        items[id] = { id: id, name: r.getAttribute('data-name'), size: size, price: +r.getAttribute('data-price'), qty: 1,
          art: r.querySelector('use').getAttribute('href'), cls: r.querySelector('svg').getAttribute('class') };
        order.push(id);
      }
      render();
      if (!silent) say(items[id].name + ' əlavə olundu. ' + used() + ' / ' + cap + ' yer.');
    }
    function dec(id) {
      if (!items[id]) return;
      items[id].qty--;
      if (items[id].qty <= 0) { order.splice(order.indexOf(id), 1); delete items[id]; }
      render(); say('Qutuda ' + used() + ' / ' + cap + ' yer.');
    }
    function move(id, d) {
      var i = order.indexOf(id), j = i + d; if (j < 0 || j >= order.length) return;
      order.splice(i, 1); order.splice(j, 0, id); render();
    }

    function render() {
      var u = used(), pct = Math.min(100, Math.round(u / cap * 100));
      var meter = $('#meter');
      meter.querySelector('strong').textContent = u + ' / ' + cap + ' yer';
      meter.setAttribute('aria-valuenow', u); meter.setAttribute('aria-valuemax', cap);
      meter.querySelector('.bar i').style.width = pct + '%';
      meter.classList.toggle('is-full', u >= cap);
      /* capacity cave: gable pentagon outline (same polygon as the windows, shoulder 54%) with one square per slot */
      var slots = '';
      for (var k = 0; k < cap; k++) {
        var row = Math.floor(k / 4), inRow = Math.min(4, cap - row * 4), col = k % 4;
        var x = (84 - (inRow * 14 + (inRow - 1) * 4)) / 2 + col * 18, y = 90 - row * 18;
        slots += '<rect x="' + x + '" y="' + y + '" width="14" height="14" ' + (k < u ? 'fill="#ece7e0" stroke="#ece7e0"' : 'fill="none" stroke="#aca59b"') + ' stroke-width="1.5"/>';
      }
      $('#cave').innerHTML = '<svg viewBox="0 0 84 112" aria-hidden="true" focusable="false"><path d="M42 2L82 60V110H2V60Z" fill="#1a1715" stroke="#7b7268" stroke-width="2"/>' + slots + '</svg>';

      $('#base-name').textContent = boxName; $('#base-meta').textContent = boxDims + ' · ' + money(boxPrice);

      var html = '';
      order.forEach(function (id, i) {
        var it = items[id];
        html += '<li class="s-row"><span class="thumb thumb--sm"><svg class="' + it.cls + '" aria-hidden="true"><use href="' + it.art + '"/></svg></span>' +
          '<div><div class="nm">' + it.name + '</div><div class="meta">× ' + it.qty + ' · ' + (it.size * it.qty) + ' yer · ' + money(it.price * it.qty) + '</div></div>' +
          '<div class="ctl"><button type="button" data-up="' + id + '" aria-label="Yuxarı: ' + it.name + '"' + (i === 0 ? ' disabled' : '') + '>' + icon('i-up') + '</button>' +
          '<button type="button" data-down="' + id + '" aria-label="Aşağı: ' + it.name + '"' + (i === order.length - 1 ? ' disabled' : '') + '>' + icon('i-down') + '</button>' +
          '<button type="button" class="del" data-del="' + id + '" aria-label="Sil: ' + it.name + '">Sil</button></div></li>';
      });
      strataItems.innerHTML = html || '<li class="layer-empty">Qutunuz boşdur. Məhsul seçin.</li>';

      var itemsTotal = order.reduce(function (s, id) { return s + items[id].price * items[id].qty; }, 0), total = boxPrice + itemsTotal;
      $('#sum-box').textContent = money(boxPrice); $('#sum-items').textContent = money(itemsTotal);
      $('#sum-total').textContent = money(total); $('#bar-total').textContent = money(total); $('#bar-text').textContent = u + ' / ' + cap + ' yer';
      var cta = $$('[data-cta]'), ok = order.length >= 1;
      cta.forEach(function (b) { b.setAttribute('aria-disabled', String(!ok)); });
      $('#reason').textContent = ok ? '' : 'Ən azı 1 məhsul əlavə edin.';

      rows.forEach(function (r) {
        var id = r.getAttribute('data-id'), size = +r.getAttribute('data-size'), stock = +r.getAttribute('data-stock');
        var btn = $('[data-add]', r), st = $('.stepper', r), why = $('.why', r), inb = items[id];
        r.classList.toggle('is-blocked', stock === 0 || (!inb && u + size > cap));
        if (inb) {
          btn.hidden = true; st.hidden = false; $('output', st).textContent = inb.qty;
          $('[data-inc]', st).setAttribute('aria-disabled', String(u + size > cap)); why.textContent = u + size > cap ? 'Yer çatmır' : '';
        } else {
          btn.hidden = false; st.hidden = true;
          var block = stock === 0 ? 'Stokda yoxdur' : (u + size > cap ? 'Yer çatmır' : '');
          btn.setAttribute('aria-disabled', String(!!block)); why.textContent = block;
        }
      });
    }

    rows.forEach(function (r) {
      var id = r.getAttribute('data-id');
      $('[data-add]', r).addEventListener('click', function () { add(id); });
      $('[data-inc]', r).addEventListener('click', function () { add(id); });
      $('[data-dec]', r).addEventListener('click', function () { dec(id); });
    });
    strataItems.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-del')) { var id = b.getAttribute('data-del'); items[id].qty = 1; dec(id); }
      else if (b.hasAttribute('data-up')) move(b.getAttribute('data-up'), -1);
      else if (b.hasAttribute('data-down')) move(b.getAttribute('data-down'), 1);
    });

    $$('input[name="box"]').forEach(function (r) {
      r.addEventListener('change', function () {
        cap = +r.getAttribute('data-cap'); boxName = r.getAttribute('data-name'); boxDims = r.getAttribute('data-dims'); boxPrice = +r.getAttribute('data-price');
        var dropped = false;
        while (used() > cap && order.length) { var id = order.pop(); delete items[id]; dropped = true; }
        render(); say(dropped ? 'Qutu dəyişdi. Sığmayan məhsullar çıxarıldı.' : 'Qutu dəyişdi: ' + boxName + ', ' + cap + ' yer.');
      });
    });

    /* tabs (APG: arrows, Home, End) */
    var tabs = $$('[role="tab"]');
    /* filter state: category tab + brands (multi) + price range + name search. Brand list is rebuilt per category, counts update in place. */
    var f = { cat: 'all', brands: {}, min: null, max: null, q: '' };
    var brandBox = $('#brand-list'), pmin = $('#pk-min'), pmax = $('#pk-max'), bq = $('#brand-q');
    function nBrands() { return Object.keys(f.brands).length; }
    function inScope(r) {
      var c = r.getAttribute('data-cat');
      if (f.cat === 'all') return !(AGE[c] && !ageOk());
      return c === f.cat;
    }
    function passes(r, skipBrand) {
      var p = +r.getAttribute('data-price');
      if (!inScope(r)) return false;
      if (f.min !== null && p < f.min) return false;
      if (f.max !== null && p > f.max) return false;
      if (f.q && r.getAttribute('data-name').toLowerCase().indexOf(f.q) === -1) return false;
      if (!skipBrand && nBrands() && !f.brands[r.getAttribute('data-brand')]) return false;
      return true;
    }
    function buildBrands() {
      var seen = {};
      rows.filter(inScope).forEach(function (r) { seen[r.getAttribute('data-brand')] = 1; });
      var names = Object.keys(seen).sort(function (a, b) { return a.localeCompare(b, 'az'); });
      f.brands = {};
      brandBox.innerHTML = names.map(function (b) {
        return '<label class="check" data-brand="' + b + '"><input type="checkbox" value="' + b + '"><span class="grow">' + b + '</span><span class="n">0</span></label>';
      }).join('') + '<p class="help brand-none" hidden>Belə brend tapılmadı.</p>';
      $('#brand-find').hidden = names.length <= 8;
      if (bq) bq.value = '';
    }
    function updateFilters() {
      var n = 0;
      rows.forEach(function (r) { var ok = passes(r); r.hidden = !ok; if (ok) n++; });
      $$('.check', brandBox).forEach(function (l) {
        var b = l.getAttribute('data-brand'), c = rows.filter(function (r) { return r.getAttribute('data-brand') === b && passes(r, true); }).length, cb = $('input', l);
        $('.n', l).textContent = c; cb.disabled = c === 0 && !cb.checked; l.classList.toggle('muted', cb.disabled);
      });
      $('#pk-count').textContent = n + ' məhsul';
      $('#pk-empty').hidden = n > 0;
      $$('[data-pk-show]').forEach(function (b) { b.textContent = 'Nəticələri göstər (' + n + ')'; });
    }
    function selectCat(t) {
      tabs.forEach(function (x) { var on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; });
      f.cat = t.getAttribute('data-cat'); buildBrands(); updateFilters();
    }
    function pick(t) {
      if (t.hasAttribute('data-age') && !ageOk()) {
        var prev = $('[role="tab"][aria-selected="true"]');
        askAge(function () { selectCat(t); t.focus(); }, function () { prev.focus(); });
        return;
      }
      selectCat(t);
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { pick(t); });
      t.addEventListener('keydown', function (e) {
        var n = null;
        if (e.key === 'ArrowRight') n = tabs[(i + 1) % tabs.length];
        if (e.key === 'ArrowLeft') n = tabs[(i - 1 + tabs.length) % tabs.length];
        if (e.key === 'Home') n = tabs[0]; if (e.key === 'End') n = tabs[tabs.length - 1];
        /* age-gated tabs only take focus on arrows; Enter/Space opens the 18+ dialog */
        if (n) { e.preventDefault(); n.focus(); if (!n.hasAttribute('data-age') || ageOk()) pick(n); }
      });
    });
    var q = $('#pk-search');
    q.addEventListener('input', function () { f.q = q.value.trim().toLowerCase(); updateFilters(); });
    brandBox.addEventListener('change', function (e) {
      var cb = e.target; if (cb.checked) f.brands[cb.value] = 1; else delete f.brands[cb.value];
      updateFilters();
    });
    function num(el) { var v = parseInt(el.value, 10); return isNaN(v) ? null : v; }
    [pmin, pmax].forEach(function (el) { el.addEventListener('input', function () { f.min = num(pmin); f.max = num(pmax); updateFilters(); }); });
    $$('[data-pk-clear]').forEach(function (b) {
      b.addEventListener('click', function () {
        f.brands = {}; f.min = f.max = null; f.q = ''; pmin.value = pmax.value = q.value = '';
        $$('.preset').forEach(function (p) { p.setAttribute('aria-pressed', 'false'); });
        $$('input', brandBox).forEach(function (c) { c.checked = false; });
        updateFilters();
      });
    });
    buildBrands(); updateFilters();

    /* reset dialog */
    var dlg = $('#reset-dlg');
    $('#reset-open').addEventListener('click', function () { if (dlg.showModal) dlg.showModal(); });
    $('#reset-no').addEventListener('click', function () { dlg.close(); });
    $('#reset-yes').addEventListener('click', function () { order = []; items = {}; dlg.close(); render(); say('Qutu sıfırlandı.'); });

    $$('[data-cta]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('aria-disabled') === 'true') { say('Ən azı 1 məhsul əlavə edin.', true); return; }
        say('Səbətə əlavə olundu. Bu, maketdir: real sifariş yaranmır.');
      });
    });

    /* initial draft */
    add('kartlik', true); add('saat', true); add('etir50', true);
    msg.textContent = ''; live.textContent = '';
  }
})();
