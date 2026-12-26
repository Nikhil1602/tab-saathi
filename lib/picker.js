// A dropdown that follows the theme. With `free`, it is a text box that suggests as you type.
let n = 0;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export class Picker {
  /** host: an empty element. options: [{ value, label, hint }] */
  constructor(host, { label, free = false, placeholder = '', onchange }) {
    this.free = free; this.onchange = onchange; this.id = `pick${++n}`; this.options = []; this.value = '';
    host.classList.add('pick');
    this.box = el(free ? 'input' : 'button', 'pickbox'); this.box.setAttribute('role', 'combobox'); this.box.setAttribute('aria-label', label); this.box.setAttribute('aria-expanded', 'false'); this.box.setAttribute('aria-controls', this.id);
    if (free) { Object.assign(this.box, { spellcheck: false, autocomplete: 'off', placeholder }); this.box.setAttribute('aria-autocomplete', 'list'); } else this.box.type = 'button';
    this.list = el('div', 'picklist'); this.list.id = this.id; this.list.setAttribute('role', 'listbox'); this.list.popover = 'manual';
    host.append(this.box, this.list);
    this.box.addEventListener('click', () => (this.open && !free ? this.close() : this.show()));
    this.box.addEventListener('keydown', (e) => this.key(e));
    this.box.addEventListener('blur', () => { setTimeout(() => this.close(), 120); });
    if (free) this.box.addEventListener('input', () => { this.value = this.box.value.trim(); this.onchange(this.value); this.show(this.box.value); });
    this.list.addEventListener('pointerdown', (e) => { e.preventDefault(); const o = e.target.closest('[role=option]'); if (o) this.down = o; });
    this.list.addEventListener('click', (e) => { const o = e.target.closest('[role=option]'); if (o) this.choose(this.shown[o.dataset.i]); });
    addEventListener('resize', () => this.close()); document.addEventListener('scroll', (e) => { if (this.open && e.target !== this.list) this.close(); }, true);
  }
  set(options, value) {
    this.options = options; this.value = value ?? ''; const o = options.find((x) => x.value === this.value);
    if (this.free) this.box.value = this.value; else this.box.replaceChildren(el('span', '', o?.label || 'Choose'), ...(o?.hint ? [el('small', '', o.hint)] : []));
  }
  get open() { return this.list.matches(':popover-open'); }
  show(filter = '') {
    const f = filter.toLowerCase(); this.shown = this.options.filter((o) => !f || `${o.label} ${o.value}`.toLowerCase().includes(f)).slice(0, 300);
    if (!this.shown.length) return this.close();
    this.list.replaceChildren(...this.shown.map((o, i) => { const e = el('div', 'opt'); e.setAttribute('role', 'option'); e.id = `${this.id}-${i}`; e.dataset.i = i; e.setAttribute('aria-selected', o.value === this.value); e.append(el('span', '', o.label)); if (o.hint) e.append(el('small', '', o.hint)); return e; }));
    const r = this.box.getBoundingClientRect(), below = innerHeight - r.bottom - 14, up = below < 190 && r.top > below, room = Math.min(290, up ? r.top - 14 : below);
    Object.assign(this.list.style, { left: `${r.left}px`, width: `${r.width}px`, maxHeight: `${room}px`, top: up ? 'auto' : `${r.bottom + 6}px`, bottom: up ? `${innerHeight - r.top + 6}px` : 'auto', transformOrigin: up ? 'bottom' : 'top' });
    if (!this.open) this.list.showPopover(); this.box.setAttribute('aria-expanded', 'true');
    this.mark(this.free && f ? -1 : this.shown.findIndex((o) => o.value === this.value));
  }
  close() { if (this.open) this.list.hidePopover(); this.box.setAttribute('aria-expanded', 'false'); this.box.removeAttribute('aria-activedescendant'); }
  mark(i) {
    this.i = i; [...this.list.children].forEach((e, k) => e.classList.toggle('on', k === i)); const e = this.list.children[i];
    if (e) { this.box.setAttribute('aria-activedescendant', e.id); e.scrollIntoView({ block: 'nearest' }); } else this.box.removeAttribute('aria-activedescendant');
  }
  choose(o) { this.set(this.options, o.value); this.close(); this.onchange(o.value); }
  key(e) {
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); if (!this.open) return this.show(); const m = this.shown.length; this.mark(((this.i ?? -1) + (k === 'ArrowDown' ? 1 : this.i < 0 ? 0 : -1) + m) % m); }
    else if (k === 'Enter' || (k === ' ' && !this.free)) { if (this.open && this.i >= 0) { e.preventDefault(); this.choose(this.shown[this.i]); } else if (this.open) this.close(); }
    else if (k === 'Escape' && this.open) { e.preventDefault(); e.stopPropagation(); this.close(); }
    else if (!this.free && k.length === 1 && /\S/.test(k)) { if (!this.open) this.show(); this.mark(this.shown.findIndex((o) => o.label.toLowerCase().startsWith(k.toLowerCase()))); }
  }
}
