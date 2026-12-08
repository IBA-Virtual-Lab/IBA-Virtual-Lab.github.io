/* Site languages.
 *
 * English is the source text, written in the pages themselves. Elements marked data-i18n="key" have their
 * content translated; data-i18n-attr="attr:key; attr:key" translates attributes. Translations live in
 * assets/i18n/<code>.json as { key: { text, status } }, and assets/i18n/languages.json lists the languages
 * offered. Switching language rewrites the marked text in place: nothing is reloaded, so the game keeps running.
 *
 * Language choice, first match wins: ?lang= in the address, the visitor's last choice (localStorage),
 * the browser's languages, English. ?review=1 outlines every string not yet reviewed by a person.
 * See Site/README.md (Languages) and Site/TRANSLATING.md.
 */
(() => {
  'use strict';
  const root = document.documentElement;
  const base = document.currentScript.src.replace(/[^/]*$/, '') + 'i18n/';
  const params = new URLSearchParams(location.search);
  const review = params.get('review') === '1';
  const STORE = 'lang';

  // Every translatable place on the page, with its English text as the page was written.
  const slots = [];
  for (const el of document.querySelectorAll('[data-i18n]')) {
    slots.push({ el, key: el.getAttribute('data-i18n'), attr: null, en: el.tagName === 'TITLE' ? el.textContent : el.innerHTML });
  }
  for (const el of document.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.getAttribute('data-i18n-attr').split(';')) {
      const [attr, key] = pair.split(':').map((s) => s.trim());
      if (!attr || !key) { console.error(`i18n: malformed data-i18n-attr "${pair}" on`, el); continue; }
      slots.push({ el, key, attr, en: el.getAttribute(attr) });
    }
  }
  // Links between the site's own pages carry ?lang=, so the language follows even where storage is blocked.
  const links = [];
  for (const a of document.querySelectorAll('a[href]')) {
    const m = /^((?:index|about)\.html)(#.*)?$/.exec(a.getAttribute('href'));
    if (m) links.push({ a, page: m[1], hash: m[2] || '' });
  }

  const select = document.getElementById('lang-select');
  const picker = select && select.closest('.lang-picker');
  const cache = { en: null };
  let languages = [];
  let current = 'en';

  const storeGet = () => { try { return localStorage.getItem(STORE); } catch { return null; } };
  // Storage can be blocked (privacy settings); the choice then still travels in the links' ?lang=.
  const storeSet = (v) => { try { localStorage.setItem(STORE, v); } catch { /* see above */ } };
  const nameOf = (code) => (languages.find((l) => l.code === code) || { name: code }).name;

  // Maps a language tag (nn-NO, nb, no, en-GB, ...) to an offered language code, or null.
  function match(tag) {
    if (!tag) return null;
    const t = String(tag).toLowerCase();
    const exact = languages.find((l) => l.code.toLowerCase() === t);
    if (exact) return exact.code;
    let primary = t.split('-')[0];
    if (primary === 'no') primary = 'nb'; // plain "Norwegian" means Bokmål
    const near = languages.find((l) => l.code.toLowerCase().split('-')[0] === primary);
    return near ? near.code : null;
  }

  function resolve() {
    const asked = params.get('lang');
    if (asked) {
      const m = match(asked);
      if (m) return { code: m, remember: true };
      console.warn(`i18n: ?lang=${asked} is not offered; using the next preference.`);
    }
    const stored = match(storeGet());
    if (stored) return { code: stored, remember: false };
    for (const pref of navigator.languages || [navigator.language]) {
      const m = match(pref);
      if (m) return { code: m, remember: false };
    }
    return { code: 'en', remember: false };
  }

  async function getJson(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${r.url}`);
    return r.json();
  }

  async function load(code) {
    if (!(code in cache)) cache[code] = await getJson(base + code + '.json');
    return cache[code];
  }

  function apply(code, dict) {
    const missing = [], unreviewed = [];
    for (const el of document.querySelectorAll('[data-i18n-status], [data-i18n-missing]')) {
      el.removeAttribute('data-i18n-status');
      el.removeAttribute('data-i18n-missing');
    }
    for (const s of slots) {
      let value = s.en;
      if (dict) {
        const entry = dict[s.key];
        if (!entry || typeof entry.text !== 'string') {
          missing.push(s.key);
          if (review) s.el.setAttribute('data-i18n-missing', '');
        } else {
          value = entry.text;
          if (entry.status !== 'reviewed') {
            // Attributes and the <title> cannot be outlined; the review banner lists them instead.
            const unseen = s.el.tagName === 'TITLE' ? 'page title'
              : s.attr === 'content' ? 'search-engine description'
              : s.attr === 'aria-label' ? 'screen-reader label'
              : s.attr === 'alt' ? 'image description'
              : s.attr === 'title' ? 'frame title'
              : s.attr;
            unreviewed.push({ key: s.key, status: entry.status, unseen });
            if (review && !unseen) s.el.setAttribute('data-i18n-status', entry.status);
          }
        }
      }
      if (s.attr) s.el.setAttribute(s.attr, value);
      else if (s.el.tagName === 'TITLE') s.el.textContent = value;
      else s.el.innerHTML = value;
    }
    if (missing.length) console.error(`i18n: ${code}.json has no text for: ${missing.join(', ')}. Run Site/tools/i18n.ps1 -Update.`);

    // Tell visitors when the language they are reading is (partly) machine-translated.
    const machineMade = !!dict && Object.values(dict).some((e) => e.status !== 'reviewed');
    for (const el of document.querySelectorAll('.machine-note')) el.hidden = !machineMade;

    current = code;
    root.lang = code;
    if (select) select.value = code;

    const linkQuery = new URLSearchParams();
    if (code !== 'en') linkQuery.set('lang', code);
    if (review) linkQuery.set('review', '1');
    const lq = linkQuery.toString();
    for (const l of links) l.a.setAttribute('href', l.page + (lq ? '?' + lq : '') + l.hash);

    const q = new URLSearchParams(location.search);
    if (code === 'en') q.delete('lang'); else q.set('lang', code);
    const qs = q.toString();
    history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);

    if (review) showReview(code, dict, missing, unreviewed);
  }

  function header() { return document.querySelector('.site-header'); }

  function showNotice(text) {
    let p = document.querySelector('.i18n-notice');
    if (!p) {
      p = document.createElement('p');
      p.className = 'i18n-notice';
      p.setAttribute('role', 'status');
      p.lang = 'en';
      header().append(p);
    }
    p.textContent = text;
  }
  const clearNotice = () => document.querySelector('.i18n-notice')?.remove();

  // Review mode is for the people checking translations; its own text is in English.
  function showReview(code, dict, missing, unreviewed) {
    let box = document.querySelector('.i18n-review');
    if (!box) {
      box = document.createElement('p');
      box.className = 'i18n-review';
      box.lang = 'en';
      box.title = 'Click to hide';
      box.addEventListener('click', () => { box.hidden = true; });
      document.body.append(box);
    }
    if (!dict) { box.textContent = 'Review mode: English is the source text; choose another language to review it.'; return; }
    const count = (st) => unreviewed.filter((u) => u.status === st).length;
    const attrs = unreviewed.filter((u) => u.unseen).map((u) => `${u.key} (${u.unseen})`);
    let text = `Review mode, ${nameOf(code)}: ${unreviewed.length} of ${slots.length} strings on this page are not reviewed`
      + ` (${count('machine')} machine-translated, ${count('todo')} to translate). Dashed outline: machine-translated; red: to translate or missing.`;
    if (attrs.length) text += ` Not visible on the page: ${attrs.join(', ')}.`;
    text += ' (Click to hide.)';
    if (missing.length) text += ` Missing from ${code}.json: ${missing.join(', ')}.`;
    box.textContent = text;
  }

  async function setLanguage(code, remember, initial) {
    try {
      const dict = await load(code);
      apply(code, dict);
      if (remember) storeSet(code);
      clearNotice();
    } catch (err) {
      console.error(`i18n: could not load ${code}:`, err);
      if (initial) apply('en', null); else if (select) select.value = current;
      showNotice(`Couldn't load ${nameOf(code)}; showing ${nameOf(current)}.`);
    }
  }

  async function start() {
    try {
      languages = await getJson(base + 'languages.json');
    } catch (err) {
      console.error('i18n: could not load the language list:', err);
      showNotice("Couldn't load the list of languages; showing English.");
      return;
    }
    if (select) {
      for (const l of languages) {
        const opt = document.createElement('option');
        opt.value = l.code;
        opt.lang = l.code;
        opt.textContent = l.name;
        select.append(opt);
      }
      select.addEventListener('change', () => setLanguage(select.value, true, false));
      picker.hidden = false;
    }
    const { code, remember } = resolve();
    await setLanguage(code, remember, true);
  }

  start().finally(() => root.classList.remove('i18n-pending'));
})();
