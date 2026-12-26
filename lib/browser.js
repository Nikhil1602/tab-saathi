// Everything that touches Chrome: reading the page, real mouse and keyboard input, screenshots.
import { anyProblem } from './errors.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = {
  Enter: [13, '\r'], Tab: [9], Escape: [27], Backspace: [8], Delete: [46], ArrowUp: [38], ArrowDown: [40],
  ArrowLeft: [37], ArrowRight: [39], PageUp: [33], PageDown: [34], Home: [36], End: [35], Space: [32, ' '],
};
export const KEY_NAMES = Object.keys(KEYS);

export class Browser {
  constructor(tabId, on) {
    this.tab = tabId; this.tabs = [tabId]; this.attached = new Set(); this.on = on; this.at = { x: 200, y: 200 };
    this.h = {
      detach: (src, why) => { if (this.attached.delete(src.tabId) && src.tabId === this.tab && why === 'canceled_by_user') on.cancelled(); },
      event: (src, m, p) => { if (m === 'Page.javascriptDialogOpening' && this.attached.has(src.tabId)) this.dialog(src.tabId, p); },
      created: (t) => { if (t.openerTabId && this.tabs.includes(t.openerTabId)) { this.tabs.push(t.id); this.opened = t.id; } },
      removed: (id) => { this.tabs = this.tabs.filter((t) => t !== id); this.attached.delete(id); if (id === this.tab) { const next = this.tabs.at(-1); if (next) { this.tab = next; } else on.closed(); } },
    };
    chrome.debugger.onDetach.addListener(this.h.detach); chrome.debugger.onEvent.addListener(this.h.event);
    chrome.tabs.onCreated.addListener(this.h.created); chrome.tabs.onRemoved.addListener(this.h.removed);
  }
  async close() {
    chrome.debugger.onDetach.removeListener(this.h.detach); chrome.debugger.onEvent.removeListener(this.h.event);
    chrome.tabs.onCreated.removeListener(this.h.created); chrome.tabs.onRemoved.removeListener(this.h.removed);
    for (const t of this.tabs) await chrome.scripting.executeScript({ target: { tabId: t }, func: () => globalThis.__td?.active(false) }).catch(() => {});
    for (const t of [...this.attached]) { this.attached.delete(t); await chrome.debugger.detach({ tabId: t }).catch(() => {}); }
  }
  info() { return chrome.tabs.get(this.tab); }
  async url() { const t = await this.info(); return t.url || t.pendingUrl || ''; }

  async attach() {
    if (this.attached.has(this.tab)) return;
    try { await chrome.debugger.attach({ tabId: this.tab }, '1.3'); }
    catch (e) { throw anyProblem(/attached|cannot|allowed/i.test(e.message) ? e : new Error(`Cannot attach: ${e.message}`)); }
    this.attached.add(this.tab);
    await this.cdp('Page.enable');
    await this.cdp('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  }
  cdp(method, params = {}) { return chrome.debugger.sendCommand({ tabId: this.tab }, method, params); }
  async dialog(tabId, p) {
    const accept = p.type === 'alert' ? true : await this.on.dialog(p.type, p.message);
    if (p.type === 'alert') this.on.note(`The page showed a message: "${p.message.slice(0, 200)}"`);
    await chrome.debugger.sendCommand({ tabId }, 'Page.handleJavaScriptDialog', { accept, promptText: p.defaultPrompt || '' }).catch(() => {});
  }

  /** Calls a function of page.js in the page, adding the script first if the page is new. */
  async page(fn, ...args) {
    const target = { tabId: this.tab };
    for (let i = 0; ; i++) {
      try {
        const run = () => chrome.scripting.executeScript({ target, args: [fn, args], func: async (f, a) => (globalThis.__td ? { v: (await globalThis.__td[f](...a)) ?? null } : null) });
        let r = (await run())[0]?.result;
        if (!r) {
          await chrome.scripting.executeScript({ target, files: ['lib/page.js'] });
          await chrome.scripting.executeScript({ target, func: () => globalThis.__td.active(true) });
          r = (await run())[0]?.result;
        }
        if (r) return r.v;
        throw new Error('The page did not answer.');
      } catch (e) {
        if (i >= 4 || /cannot access|cannot be scripted|extensions gallery/i.test(e.message)) throw e;
        await sleep(250); // the page is probably changing
      }
    }
  }
  /** Waits until the page has loaded and stopped changing, within limits. */
  async settle(quiet = 250, max = 2500) {
    const t0 = Date.now(); await sleep(60);
    for (;;) {
      const waited = Date.now() - t0;
      const t = await this.info().catch(() => null); if (!t) return;
      if (/^https?:/.test(t.url || '')) {
        const s = await this.page('state').catch(() => null);
        if (s && s.ready !== 'loading' && s.idle >= quiet && (t.status === 'complete' || waited > 4000)) return;
        if (s && t.status === 'complete' && waited > max) return; // a page that never stops moving
      } else if (t.status === 'complete' && !t.pendingUrl) return;
      if (waited > 12000) return;
      await sleep(60);
    }
  }
  async followNewTab() {
    if (!this.opened) return false;
    const id = this.opened; this.opened = null;
    if (!this.tabs.includes(id)) return false;
    await this.switchTo(id); return true;
  }
  async switchTo(id) { this.tab = id; await chrome.tabs.update(id, { active: true }); await this.settle(); }

  async move(x, y, say) {
    await sleep((await this.page('cursor', x, y, say)) + 10);
    await this.page('quiet', 350); this.at = { x, y };
    await this.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  }
  async click(x, y) {
    await this.page('quiet', 500); await this.page('pulse');
    const m = { x, y, button: 'left', clickCount: 1 };
    await this.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...m });
    await this.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...m });
  }
  async insert(text) { await this.page('quiet', 500); await this.cdp('Input.insertText', { text }); }
  async key(name) {
    const [code, text] = KEYS[name]; const key = name === 'Space' ? ' ' : name;
    await this.page('quiet', 500);
    const k = { key, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
    await this.cdp('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...k, ...(text ? { text, unmodifiedText: text } : {}) });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...k }).catch(() => {});
  }
  async scroll(dir, point) {
    const s = await this.page('size'); const p = point || { x: s.w / 2, y: s.h / 2 };
    const dy = { down: s.h * .8, up: -s.h * .8, top: -1e6, bottom: 1e6 }[dir] ?? s.h * .8;
    await this.move(p.x, p.y, null); await this.page('quiet', 700);
    await this.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p.x, y: p.y, deltaX: 0, deltaY: dy });
    await sleep(250);
  }
  /** A picture of the visible page at most 1280 wide, and how its pixels map to the page. */
  async look() {
    await this.page('mask', true);
    let data; try { await sleep(40); ({ data } = await this.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 })); } finally { await this.page('mask', false); }
    const s = await this.page('size');
    const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob());
    const w = Math.min(1280, Math.round(s.w)), h = Math.round(s.h * w / s.w);
    const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: .7 })).arrayBuffer());
    let bin = ''; for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode(...b.subarray(i, i + 8192));
    return { image: btoa(bin), w, h, scale: s.w / w };
  }
}
