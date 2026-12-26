// Settings, API keys and the usage history.
import { PROVIDERS } from './models.js';
import { VOICES } from './voice.js';

const S = chrome.storage;
S.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
const saved = await S.local.get(['settings', 'keys', 'usage']);
export const settings = { welcomed: false, theme: 'system', remember: true, pauseOnMove: false, full: false, careful: true, limit: 500000, provider: 'anthropic', models: {}, bases: {}, ...saved.settings,
  voice: { provider: 'deepgram', lang: 'auto', autosend: true, models: {}, urls: {}, region: '', ...saved.settings?.voice } };
export const keys = { ai: {}, voice: {}, ...saved.keys, ...(await S.session.get('keys')).keys };
export const usage = saved.usage || { days: {} };

export const saveSettings = () => S.local.set({ settings });
export async function saveKeys() {
  if (settings.remember) { await S.local.set({ keys }); await S.session.remove('keys'); } else { await S.session.set({ keys }); await S.local.remove('keys'); }
}
export const today = (back = 0) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const dayUse = (k = today()) => ({ in: 0, out: 0, cached: 0, calls: 0, ms: 0, tasks: 0, voice: 0, models: {}, ...usage.days[k] });
let timer;
export function count(add, model) {
  const k = today(), d = dayUse(k); for (const [x, v] of Object.entries(add)) d[x] = (d[x] || 0) + v;
  if (model) d.models[model] = (d.models[model] || 0) + (add.in || 0) + (add.out || 0);
  usage.days[k] = d; for (const old of Object.keys(usage.days).sort().slice(0, -30)) delete usage.days[old];
  clearTimeout(timer); timer = setTimeout(() => S.local.set({ usage }), 400);
}
export function clearUsage() { usage.days = {}; return S.local.set({ usage }); }

export function goodAddress(text, ws = false) {
  let u; try { u = new URL(text); } catch { return false; }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
  return u.protocol === 'https:' || (ws && u.protocol === 'wss:') || (local && (u.protocol === 'http:' || (ws && u.protocol === 'ws:')));
}
/** What the agent needs, or a sentence saying what is missing. */
export function ai() {
  const p = settings.provider, P = PROVIDERS[p], c = { provider: p, model: settings.models[p] || P.models[0] || '', base: settings.bases[p] || '', key: keys.ai[p] || '' };
  if (!c.key && !P.local) return { missing: `Paste your ${P.name} API key to begin.` };
  if (!c.model) return { missing: 'Choose a model.' };
  if (c.base && !goodAddress(c.base)) return { missing: 'The API address must start with https:// (http works only on this computer).' };
  return c;
}
export function voice() {
  const v = settings.voice, p = v.provider, V = VOICES[p], c = { provider: p, lang: v.lang, model: v.models[p] || V.model || '', url: v.urls[p] || V.url || '', region: v.region.trim().toLowerCase(), key: keys.voice[p] || (p === 'groq' ? keys.ai.groq : '') || '' };
  if (!c.key && !V.local) return { missing: `Paste your ${V.name} key to use voice.` };
  if (V.region && !c.region && !c.url) return { missing: 'Enter your Azure region, such as centralindia.' };
  if (c.url && !goodAddress(c.url, true)) return { missing: 'The voice address must start with https:// (http works only on this computer).' };
  return c;
}
