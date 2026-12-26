// Runs inside the web page, in the extension's own isolated world (the page can't call or see it).
(() => {
  if (globalThis.__td) return;
  const S = {
    doc: Math.random().toString(36).slice(2, 10),
    ids: new WeakMap(), els: new Map(), next: 1,
    lastChange: Date.now(), active: false, quietUntil: 0,
  };
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const isEl = (n) => n && n.nodeType === 1;

  const watch = (root) => new MutationObserver((ms) => {
    if (ms.some((m) => m.target !== cursor.host)) S.lastChange = Date.now();
  }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true });

  // ---------- what an element is ----------
  const SENSITIVE_AUTO = /(^|\s)(cc-|one-time-code|current-password|new-password)/i;
  const SENSITIVE_NAME = /pass(word|code|phrase)|card.?(num|no\b)|credit.?card|debit.?card|\bcvv|\bcvc|security.?code|\botp\b|one.?time|\bpin\b|\bupi.?pin|\bssn\b|social.?security|aadhaa?r|\biban\b|account.?num|routing.?num|secret|api.?key|private.?key|seed.?phrase/i;
  const words = (s) => (s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');

  function labelOf(el) {
    const doc = el.ownerDocument;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const root = el.getRootNode();
      const t = norm(by.split(/\s+/).map((i) => (root.getElementById?.(i) || doc.getElementById(i))?.textContent || '').join(' '));
      if (t) return cut(t, 100);
    }
    const aria = norm(el.getAttribute('aria-label'));
    if (aria) return cut(aria, 100);
    if (el.labels?.length) {
      const t = norm([...el.labels].map((l) => { const c = l.cloneNode(true); c.querySelectorAll('select,textarea,input,button,script,style').forEach((x) => x.remove()); return c.textContent; }).join(' '));
      if (t) return cut(t, 100);
    }
    const tag = el.localName;
    if (tag === 'input' && /^(submit|button|reset)$/.test(el.type)) return cut(norm(el.value || el.type), 100);
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable)
      return cut(norm(el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || el.title || words(el.name || el.id)), 100);
    const t = norm(el.innerText || '');
    if (t) return cut(t, 100);
    const img = el.querySelector?.('img[alt],svg title,[aria-label],[title]');
    return cut(norm(el.title || el.getAttribute('alt') || el.getAttribute('data-tooltip') ||
      img?.getAttribute?.('alt') || img?.getAttribute?.('aria-label') || img?.getAttribute?.('title') ||
      (img?.localName === 'title' ? img.textContent : '')), 100);
  }
  function sensitive(el) {
    if (el.localName !== 'input' && el.localName !== 'textarea' && !el.isContentEditable) return false;
    if (el.type === 'password') return true;
    if (SENSITIVE_AUTO.test(el.getAttribute('autocomplete') || '')) return true;
    return SENSITIVE_NAME.test([words(el.name), words(el.id), labelOf(el), el.getAttribute('placeholder')].join(' | '));
  }
  const TEXT_TYPES = /^(text|search|email|url|tel|number|password|date|time|datetime-local|month|week|)$/;
  const editable = (el) => (el.localName === 'input' && TEXT_TYPES.test(el.type)) || el.localName === 'textarea' || el.isContentEditable;
  function isSearch(el) {
    if (el.type === 'search' || el.getAttribute('role') === 'searchbox') return true;
    if (el.closest('[role=search],search')) return true;
    const own = [words(el.name), words(el.id), labelOf(el)].join(' ');
    if (editable(el) && el.localName !== 'textarea' && (/\b(search|find|filter|look up)\b|खोज/i.test(own) || el.name === 'q')) return true;
    const f = el.form || el.closest('form');
    if (el.localName === 'textarea' && el.name === 'q' && f?.method === 'get') return true; // Google's search box
    if (!editable(el) && f && f.method === 'get') {
      const boxes = [...f.elements].filter((x) => editable(x) && x.type !== 'hidden');
      return boxes.length === 1 && isSearch(boxes[0]);
    }
    return false;
  }
  function kind(el) {
    const r = el.getAttribute('role');
    if (r && !/^(presentation|none|generic)$/.test(r)) return r;
    const t = el.localName;
    if (t === 'a') return 'link';
    if (t === 'input') return { checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', reset: 'button', image: 'button', file: 'file picker', range: 'slider' }[el.type] || 'textbox';
    if (t === 'textarea' || el.isContentEditable) return 'textbox';
    if (t === 'select') return 'dropdown';
    if (t === 'summary') return 'button';
    return t === 'button' ? 'button' : 'clickable';
  }
  const ROLES = /^(button|link|checkbox|radio|switch|tab|menuitem|menuitemcheckbox|menuitemradio|option|combobox|textbox|searchbox|slider|spinbutton|treeitem)$/;
  function interactive(el, cs) {
    const t = el.localName;
    if (t === 'a') return el.hasAttribute('href') || cs.cursor === 'pointer';
    if (/^(button|select|textarea|summary)$/.test(t)) return true;
    if (t === 'input') return el.type !== 'hidden';
    if (ROLES.test(el.getAttribute('role') || '')) return true;
    if (el.isContentEditable && !el.parentElement?.isContentEditable) return true;
    if (el.hasAttribute('onclick')) return true;
    // Chat lists, inboxes and tables: rows that open something but aren't marked as buttons.
    if (el.hasAttribute('tabindex') && t !== 'body' && t !== 'iframe') {
      const text = (el.textContent || '').length;
      if (text && text < 600 && /^(row|gridcell|listitem|article|cell)$/.test(el.getAttribute('role') || '')) return true;
      if (text && text < 200 && !el.querySelector('a[href],button,input,select,textarea,[tabindex],[role=button],[contenteditable=true]')) return true;
    }
    if (cs.cursor === 'pointer') {
      const p = el.parentElement;
      return !!p && getComputedStyle(p).cursor !== 'pointer';
    }
    return false;
  }
  function idOf(el) {
    let id = S.ids.get(el);
    if (!id) { id = S.next++; S.ids.set(el, id); S.els.set(id, new WeakRef(el)); }
    return id;
  }
  const get = (id) => { const e = S.els.get(Number(id))?.deref(); return e?.isConnected ? e : null; };

  function describeLine(el) {
    const k = kind(el), label = labelOf(el), bits = [];
    if (el.localName === 'a' && el.href) { try { const u = new URL(el.href); if (u.host !== location.host) bits.push(`goes to ${u.host}`); } catch {} }
    if (sensitive(el)) bits.push(el.value ? 'private field, filled' : 'private field, only the user may fill it');
    else if (el.localName === 'select') {
      bits.push(`selected "${cut(norm(el.selectedOptions[0]?.text), 60)}"`);
      const o = [...el.options].map((x) => cut(norm(x.text), 40));
      bits.push(`options: ${o.slice(0, 25).join(' | ')}${o.length > 25 ? ` | …${o.length - 25} more` : ''}`);
    } else if (el.type === 'checkbox' || el.type === 'radio') bits.push(el.checked ? 'checked' : 'not checked');
    else if (editable(el)) {
      const v = norm(el.isContentEditable ? el.innerText : el.value);
      bits.push(v ? `value "${cut(v, 200)}"` : 'empty');
      const t = el.type; if (/date|time|month|week|number/.test(t)) bits.push(t);
    }
    for (const a of ['expanded', 'selected', 'pressed', 'checked']) { const v = el.getAttribute('aria-' + a); if (v && v !== 'undefined') bits.push(`${a}=${v}`); }
    if (el.required) bits.push('required');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') bits.push('disabled');
    if (el.validationMessage && (el.value || el.matches?.(':user-invalid'))) bits.push(`invalid: ${cut(el.validationMessage, 80)}`);
    return `[${idOf(el)}] ${k} "${label || 'no label'}"${bits.length ? ` (${bits.join('; ')})` : ''}`;
  }

  // ---------- reading the page ----------
  const SKIP = /^(script|style|noscript|template|head|meta|link|svg|canvas|video|audio|object|embed)$/;
  function snapshot(maxChars = 16000) {
    const out = []; let size = 0, buf = '', full = false;
    const vh = innerHeight;
    const push = (s) => { if (full) return; if (size + s.length > maxChars) { full = true; return; } out.push(s); size += s.length + 1; };
    const flush = () => { const t = norm(buf); buf = ''; if (t) push(cut(t, 600)); };
    const inRange = (r, dy) => r.bottom + dy > -40 && r.top + dy < vh * 1.8;
    const walk = (node, dy) => {
      if (full) return;
      if (node.nodeType === 3) {
        if (node.data.trim() && !node.parentElement?.closest('label')?.control?.checkVisibility?.()) {
          const rg = node.ownerDocument.createRange(); rg.selectNodeContents(node);
          const r = rg.getBoundingClientRect();
          if ((r.width || r.height) && inRange(r, dy)) buf += ' ' + node.data;
        }
        return;
      }
      if (node.nodeType === 11) { for (const c of node.childNodes) walk(c, dy); return; }
      if (!isEl(node) || node === cursor.host) return;
      const tag = node.localName;
      if (tag === 'canvas') { const r = node.getBoundingClientRect(); if (r.width > 80 && inRange(r, dy)) { flush(); push('(a drawn area the text view can\'t read; use look to see it)'); } return; }
      if (SKIP.test(tag) || node.getAttribute('aria-hidden') === 'true' && !node.querySelector('input,button,a[href]')) return;
      const cs = getComputedStyle(node);
      if (cs.display === 'none') return;
      const shown = cs.visibility === 'visible' && Number(cs.opacity) > 0.02;
      if (tag === 'iframe' || tag === 'frame') {
        const r = node.getBoundingClientRect();
        if (!shown || r.width < 30 || r.height < 30 || !inRange(r, dy)) return;
        flush();
        let d = null; try { d = node.contentDocument; } catch {}
        if (d?.body) { push('-- embedded frame --'); walk(d.body, dy + r.top + node.clientTop); flush(); push('-- end of frame --'); }
        else { let h = ''; try { h = new URL(node.src).host; } catch {} push(`(embedded frame from ${h || 'another site'}, can't be read or used)`); }
        return;
      }
      const hiddenInput = tag === 'input' && (node.type === 'checkbox' || node.type === 'radio') && !shown;
      if (interactive(node, cs) && (shown || hiddenInput)) {
        const r = node.getBoundingClientRect();
        if ((r.width > 1 && r.height > 1) || hiddenInput) {
          if (inRange(r, dy)) { flush(); push(describeLine(node) + (r.top + dy >= vh ? ' (below the visible part)' : '')); }
          if (/^(a|button|input|select|textarea|summary)$/.test(tag) || node.isContentEditable) return;
          // A clickable wrapper: its text is already the label, but show controls inside it.
          for (const c of (node.shadowRoot || node).querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea')) {
            const q = c.getBoundingClientRect();
            if (q.width > 1 && inRange(q, dy)) push('  ' + describeLine(c));
          }
          return;
        }
      }
      if (/^h[1-6]$/.test(tag) && shown) { const r = node.getBoundingClientRect(); if (inRange(r, dy)) { flush(); if (!node.querySelector('a[href],button')) { push('# ' + cut(norm(node.innerText), 200)); return; } } }
      const block = !/^inline/.test(cs.display) && cs.display !== 'contents';
      if (block) flush();
      if (tag === 'slot') { const a = node.assignedNodes(); for (const c of a.length ? a : node.childNodes) walk(c, dy); }
      else for (const c of (node.shadowRoot || node).childNodes) if (shown || isEl(c)) walk(c, dy);
      if (block) flush();
    };
    // An open modal is what matters: read it first.
    const modals = [...document.querySelectorAll('dialog[open],[aria-modal=true]')].filter((m) => m.checkVisibility?.());
    if (modals.length) { push('-- open dialog --'); walk(modals.at(-1), 0); flush(); push('-- rest of the page --'); }
    if (document.body) walk(document.body, 0);
    flush();
    const h = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
    const above = Math.round(scrollY), below = Math.max(0, Math.round(h - scrollY - vh));
    if (full) {
      out.push('(page text cut here; scroll to read more)');
      // Boxes to type in matter most, so they are listed even when the page is too long.
      const listed = out.join('\n');
      for (const f of document.querySelectorAll('input,textarea,[contenteditable=true],[role=textbox]')) {
        if (!editable(f) || !f.checkVisibility?.() || f.parentElement?.isContentEditable) continue;
        const r = f.getBoundingClientRect(); if (r.width < 2 || !inRange(r, 0)) continue;
        const line = describeLine(f); if (!listed.includes(line.match(/^\[\d+\]/)[0])) out.push(line);
      }
    }
    return { controls: S.next - 1, doc: S.doc, url: location.href, title: document.title, text: out.join('\n'), above, below, vh };
  }

  // ---------- finding and checking an element before acting ----------
  function frameOffset(el) {
    let x = 0, y = 0, w = el.ownerDocument.defaultView;
    while (w && w !== window && w.frameElement) {
      const r = w.frameElement.getBoundingClientRect();
      x += r.left + w.frameElement.clientLeft; y += r.top + w.frameElement.clientTop; w = w.parent;
    }
    return { x, y };
  }
  function deepAt(x, y) {
    let root = document, el = null, ox = 0, oy = 0;
    for (let i = 0; i < 20; i++) {
      const h = root.elementFromPoint(x - ox, y - oy);
      if (!h || h === el) break;
      el = h;
      if (h.shadowRoot) { root = h.shadowRoot; continue; }
      if (h.localName === 'iframe') {
        let d = null; try { d = h.contentDocument; } catch {}
        if (!d) break;
        const r = h.getBoundingClientRect(); ox += r.left + h.clientLeft; oy += r.top + h.clientTop; root = d; continue;
      }
      break;
    }
    return el;
  }
  const up = (n) => n.parentNode || n.host || null;
  const inside = (n, el) => { for (; n; n = up(n)) if (n === el) return true; return false; };
  function facts(el) {
    const f = el.form || el.closest?.('form');
    const t = el.localName;
    const hasData = !!f && [...f.elements].some((x) => (editable(x) && x.value) || ((x.type === 'checkbox' || x.type === 'radio') && x.checked));
    return {
      doc: S.doc, tag: t, type: el.type || '', kind: kind(el), label: labelOf(el), sensitive: sensitive(el),
      editable: editable(el), rich: !!el.isContentEditable, search: isSearch(el),
      submit: !!f && ((t === 'button' && el.type === 'submit') || (t === 'input' && /submit|image/.test(el.type))),
      formHasData: hasData, isLink: t === 'a' && /^https?:/.test(el.href || '') && el.getAttribute('role') !== 'button',
      disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
    };
  }
  const control = (el) => { for (let n = el; n; n = up(n)) if (isEl(n) && interactive(n, getComputedStyle(n))) return n; return el; };

  const api = {
    snapshot,
    state: () => ({ doc: S.doc, idle: Date.now() - S.lastChange, ready: document.readyState, url: location.href }),
    describe(id) { const el = get(id); return el ? facts(el) : { gone: true, doc: S.doc }; },
    describeAt(x, y) { const el = deepAt(x, y); return el ? { ...facts(control(el)), x, y } : { gone: true, doc: S.doc }; },
    describeFocused() {
      let a = document.activeElement;
      for (;;) {
        if (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
        else if (a?.localName === 'iframe') { let d = null; try { d = a.contentDocument; } catch {} if (!d) return { doc: S.doc, tag: 'iframe', label: '', foreign: true }; a = d.activeElement; }
        else break;
      }
      return a && a !== document.body ? facts(a) : { doc: S.doc, tag: 'body', label: '', none: true };
    },
    /** Scrolls to the element and returns a point where a click really lands on it. */
    async point(id) {
      let el = get(id);
      if (!el) return { gone: true };
      let box = el;
      const tiny = (e) => { const r = e.getBoundingClientRect(); return r.width < 2 || r.height < 2 || getComputedStyle(e).visibility !== 'visible' || Number(getComputedStyle(e).opacity) < 0.02; };
      if (tiny(el) && el.labels?.[0]) box = el.labels[0];
      const off = () => frameOffset(box);
      const vis = () => { const r = box.getBoundingClientRect(), o = off(); return r.top + o.y >= 0 && r.bottom + o.y <= innerHeight && r.left + o.x >= 0 && r.right + o.x <= innerWidth; };
      if (!vis()) { box.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); await new Promise((r) => setTimeout(r, 80)); }
      const o = off();
      let cover = null;
      for (const r of [...box.getClientRects()].sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 3)) {
        for (const [fx, fy] of [[.5, .5], [.25, .5], [.75, .5], [.5, .25], [.5, .8], [.1, .5]]) {
          const x = o.x + r.left + r.width * fx, y = o.y + r.top + r.height * fy;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          const h = deepAt(x, y);
          if (h && (inside(h, box) || inside(h, el))) return { x, y };
          cover ||= h;
        }
      }
      return cover ? { covered: describeLine(control(cover)) } : { hidden: true };
    },
    /** Focus is already in the field; choose what the typed text replaces. */
    prepareTyping(id, replace) {
      const el = get(id); if (!el) return { gone: true };
      el.focus();
      if (el.isContentEditable) {
        const s = el.ownerDocument.getSelection(), r = el.ownerDocument.createRange();
        r.selectNodeContents(el); if (!replace) r.collapse(false);
        s.removeAllRanges(); s.addRange(r);
      } else if (replace) el.select?.(); else { try { el.setSelectionRange(el.value.length, el.value.length); } catch {} }
      return { ok: true };
    },
    setValue(id, v) {
      const el = get(id); if (!el) return { gone: true };
      Object.getOwnPropertyDescriptor(el.ownerDocument.defaultView.HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      return { value: el.value };
    },
    valueOf(id) { const el = get(id); return el ? { value: el.isContentEditable ? el.innerText : el.value, checked: el.checked } : { gone: true }; },
    select(id, option) {
      const el = get(id); if (!el) return { gone: true };
      if (el.localName !== 'select') return { error: 'not a dropdown list; click it instead' };
      const w = norm(option).toLowerCase(), o = [...el.options];
      const hit = o.find((x) => norm(x.text).toLowerCase() === w) || o.find((x) => x.value.toLowerCase() === w) ||
        (o.filter((x) => norm(x.text).toLowerCase().includes(w)).length === 1 ? o.find((x) => norm(x.text).toLowerCase().includes(w)) : null);
      if (!hit) return { error: `no single option matches "${option}"` };
      if (hit.disabled) return { error: 'that option is disabled' };
      el.selectedIndex = hit.index;
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      return { value: norm(hit.text) };
    },
    size: () => ({ w: innerWidth, h: innerHeight, x: scrollX, y: scrollY }),
    mask(on) {
      const go = (root) => { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) go(el.shadowRoot); if (/^(input|textarea)$/.test(el.localName) && sensitive(el)) { if (on) { el.dataset.tdF = el.style.filter; el.style.filter = 'blur(12px)'; } else if ('tdF' in el.dataset) { el.style.filter = el.dataset.tdF; delete el.dataset.tdF; } } } };
      go(document);
      if (cursor.host) cursor.host.style.display = on ? 'none' : '';
    },
    // ---------- the visible cursor, and noticing the user ----------
    cursor(x, y, say) { return cursor.move(x, y, say); },
    pulse() { cursor.pulse(); },
    active(on) { S.active = on; if (on) cursor.make(); else cursor.remove(); },
    quiet(ms) { S.quietUntil = Date.now() + ms; track.at = null; },
  };

  const cursor = {
    host: null,
    make() {
      if (this.host?.isConnected) return;
      const h = document.createElement('div');
      h.setAttribute('aria-hidden', 'true');
      h.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
      const r = h.attachShadow({ mode: 'closed' });
      r.innerHTML = `<style>
        #f{position:fixed;inset:0;box-shadow:inset 0 0 0 2px #22d3ff99,inset 0 0 26px #2f6bff55;opacity:0;transition:opacity .3s}
        #c{position:fixed;left:0;top:0;opacity:0;transform:translate(${innerWidth / 2}px,${innerHeight / 2}px);transition:transform .24s cubic-bezier(.3,.7,.2,1),opacity .2s}
        .on #f,.on #c{opacity:1}
        #a{position:absolute;left:-2px;top:-2px;filter:drop-shadow(0 2px 3px #0005);transform-origin:2px 2px}#a.go{animation:k .28s ease-out}@keyframes k{45%{transform:scale(.8)}}
        #r{position:absolute;left:-18px;top:-18px;width:36px;height:36px;border-radius:50%;background:#22d3ff;opacity:0}
        #r.go{animation:p .45s ease-out}@keyframes p{0%{opacity:.5;transform:scale(.2)}100%{opacity:0;transform:scale(1.5)}}
        #t{position:absolute;left:18px;top:22px;box-sizing:border-box;width:max-content;max-width:min(260px,70vw);overflow-wrap:anywhere;background:linear-gradient(120deg,#0b1533,#14306f);color:#fff;font:500 13px/1.4 Poppins,system-ui,sans-serif;padding:6px 11px;border-radius:11px;box-shadow:0 0 0 1px #22d3ff66,0 6px 18px #0a1a4a55}
        #t.l{left:auto;right:8px}#t.u{top:auto;bottom:10px}#t.go{animation:s .2s ease-out}@keyframes s{from{opacity:0;transform:translateY(4px)}}
        #t:empty{display:none}@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
        </style><div id=w><div id=f></div><div id=c><div id=r></div><svg id=a width=22 height=26 viewBox="0 0 22 26"><path d="M2 2v19l5.2-4.8 3.4 7.6 3.6-1.6-3.4-7.4h7z" fill="#1f5eff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg><div id=t></div></div></div>`;
      const g = (i) => r.getElementById(i);
      this.w = g('w'); this.c = g('c'); this.t = g('t'); this.r = g('r'); this.a = g('a'); this.host = h; this.p = [innerWidth / 2, innerHeight / 2];
      document.documentElement.append(h); this.c.getBoundingClientRect(); this.w.className = 'on';
    },
    replay(e) { e.classList.remove('go'); void e.getBoundingClientRect(); e.classList.add('go'); },
    /** Moves the cursor and returns how long that takes, so the click waits for it to arrive. */
    move(x, y, say) {
      this.make(); let ms = 0;
      if (x != null) {
        const d = Math.hypot(x - this.p[0], y - this.p[1]); this.p = [x, y];
        ms = matchMedia('(prefers-reduced-motion:reduce)').matches || d < 2 ? 0 : Math.round(Math.min(340, 140 + d * .25));
        this.c.style.transitionDuration = `${ms}ms,.2s`; this.c.style.transform = `translate(${x}px,${y}px)`;
        this.t.classList.toggle('l', x > innerWidth - 290); this.t.classList.toggle('u', y > innerHeight - 110);
      }
      const s = say != null && cut(say, 80); if (s !== false && s !== this.t.textContent) { this.t.textContent = s; this.replay(this.t); }
      return ms;
    },
    pulse() { this.make(); this.replay(this.r); this.replay(this.a); },
    remove() { const h = this.host; if (!h) return; this.host = null; this.w.className = ''; setTimeout(() => h.remove(), 320); },
  };
  const track = { at: null, dist: 0, t: 0 };
  const tell = (kind) => { if (S.active) chrome.runtime.sendMessage({ td: 'user', kind }).catch(() => {}); };
  const mine = (e) => !e.isTrusted || Date.now() < S.quietUntil;
  addEventListener('keydown', (e) => { if (mine(e)) return; if (e.key === 'Escape') tell('esc'); else if (!/^(Shift|Control|Alt|Meta)$/.test(e.key)) tell('type'); }, true);
  addEventListener('mousedown', (e) => { if (!mine(e)) tell('click'); }, true);
  addEventListener('mousemove', (e) => {
    if (mine(e)) { track.at = null; return; }
    const now = Date.now();
    if (!track.at || now - track.t > 400) { track.at = [e.clientX, e.clientY]; track.dist = 0; track.t = now; return; }
    track.dist += Math.hypot(e.clientX - track.at[0], e.clientY - track.at[1]);
    track.at = [e.clientX, e.clientY]; track.t = now;
    if (track.dist > 90) { track.dist = 0; tell('move'); }
  }, true);
  watch(document);
  globalThis.__td = api;
})();
