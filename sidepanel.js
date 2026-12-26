import { Agent } from './lib/agent.js';
import { PROVIDERS, listModels } from './lib/models.js';
import { VOICES, LANGUAGES, Voice, MicBlocked } from './lib/voice.js';
import { Orb, Wave, repaint } from './lib/visual.js';
import { Picker } from './lib/picker.js';
import { anyProblem } from './lib/errors.js';
import * as store from './lib/store.js';

const { settings, keys, usage } = store;
const $ = (id) => document.getElementById(id), all = (q, r = document) => [...r.querySelectorAll(q)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const calm = matchMedia('(prefers-reduced-motion:reduce)'), log = $('log');
const num = (n) => Math.round(n).toLocaleString('en-IN');
const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));

// ---------- screens ----------
let screen = '';
function show(name) {
  screen = name;
  for (const v of all('.view')) { const on = v.id === name || (v.id === 'chat' && (name === 'settings' || name === 'usage')); v.classList.toggle('on', on); v.inert = v.id !== name; }
  if (name === 'usage') drawUsage();
  if (name === 'chat') setTimeout(() => $('text').focus({ preventScroll: true }), 60);
}
function theme(t) { if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; repaint(); }
theme(settings.theme);
const fold = (id, on) => { $(id).classList.toggle('open', on); $(id).inert = !on; };
$('begin').onclick = () => { settings.welcomed = true; store.saveSettings(); const c = store.ai(); if (c.missing) openSettings('ai', c.missing); else show('chat'); };
$('report').onclick = async () => {
  const r = agent.report(); if (!r) { $('reported').textContent = 'Run a task first, then copy its report.'; return; }
  await navigator.clipboard.writeText(`Tab Saathi ${chrome.runtime.getManifest().version}, ${settings.provider} ${store.ai().model || ''}, full access ${settings.full ? 'on' : 'off'}\n${r}`); $('reported').textContent = 'Copied. Read it through, then paste it where you want to share it.';
};
$('home').onclick = () => show('welcome');
$('gear').onclick = () => openSettings(tab); $('stats').onclick = () => show('usage');
for (const b of all('.back')) b.onclick = () => show('chat');

// ---------- settings ----------
let tab = 'ai';
function openSettings(t, problem = '') { pickTab(t); fillAI(); fillVoice(); $('bad').textContent = problem; show('settings'); }
function pickTab(t) {
  tab = t; all('[data-t]').forEach((b, i) => { const on = b.dataset.t === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on) b.parentElement.style.setProperty('--at', i); });
  for (const p of all('[data-p]')) p.hidden = p.dataset.p !== t;
  $('bad').textContent = ''; document.querySelector('#settings .page').scrollTop = 0;
}
for (const b of all('[data-t]')) { b.onclick = () => pickTab(b.dataset.t); b.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const l = all('[data-t]'), n = l[(l.indexOf(b) + d + l.length) % l.length]; pickTab(n.dataset.t); n.focus(); } }; }
let saving; const save = () => { $('bad').textContent = ''; clearTimeout(saving); saving = setTimeout(store.saveSettings, 200); };
const found = {}; // models each provider says this key can use
const modelList = (p) => [...new Set([...PROVIDERS[p].models, ...(found[p] || [])])].map((m) => ({ value: m, label: m }));
const provider = new Picker($('provider'), { label: 'AI provider', onchange: (v) => { settings.provider = v; $('checked').textContent = ''; save(); fillAI(); } });
const model = new Picker($('model'), { label: 'Model', free: true, placeholder: 'Model name', onchange: (v) => { settings.models[settings.provider] = v; save(); } });
function fillAI() {
  const p = settings.provider, P = PROVIDERS[p];
  provider.set(Object.entries(PROVIDERS).map(([value, x]) => ({ value, label: x.name, hint: x.hint })), p);
  model.set(modelList(p), settings.models[p] || P.models[0] || '');
  $('key').value = keys.ai[p] || ''; $('key').placeholder = P.local ? 'Only if your server needs one' : 'Paste your key'; $('getkey').hidden = !P.keys; if (P.keys) $('getkey').href = P.keys; $('getkey').textContent = `Get your ${P.name} key`;
  $('base').value = settings.bases[p] || P.base; $('ainote').textContent = P.note || '';
}
$('key').oninput = () => { keys.ai[settings.provider] = $('key').value.trim(); store.saveKeys(); $('bad').textContent = ''; };
$('base').oninput = () => { const v = $('base').value.trim(), p = settings.provider; if (v && v !== PROVIDERS[p].base) settings.bases[p] = v; else delete settings.bases[p]; save(); };
$('check').onclick = async () => {
  const p = settings.provider, base = settings.bases[p] || '', c = $('checked'); c.className = 'hint';
  if (base && !store.goodAddress(base)) { c.className = 'hint poor'; c.textContent = 'The API address must start with https:// (http works only on this computer).'; return; }
  $('check').disabled = true; c.textContent = 'Checking…';
  try { found[p] = await listModels({ provider: p, base, key: keys.ai[p] || '' }); if (p !== settings.provider) return; model.set(modelList(p), settings.models[p] || PROVIDERS[p].models[0] || ''); c.className = 'hint good'; c.textContent = `Connected. ${found[p].length} models to choose from.`; if (found[p].length && model.value && !found[p].includes(model.value)) { c.textContent += ` "${model.value}" isn't one of them, so pick another.`; } }
  catch (e) { const q = anyProblem(e); c.className = 'hint poor'; c.textContent = `${q.title}. ${q.text}`; } finally { $('check').disabled = false; }
};
for (const b of all('.peek')) b.onclick = () => { const i = b.previousElementSibling, on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? 'Hide key' : 'Show key'); };
const V = settings.voice;
const vprovider = new Picker($('vprovider'), { label: 'Voice provider', onchange: (v) => { V.provider = v; save(); fillVoice(); } });
const vlang = new Picker($('vlang'), { label: 'Language you speak', onchange: (v) => { V.lang = v; save(); } });
function fillVoice() {
  const p = V.provider, P = VOICES[p];
  vprovider.set(Object.entries(VOICES).map(([value, x]) => ({ value, label: x.name, hint: x.hint })), p); vlang.set(LANGUAGES.map(([value, label]) => ({ value, label })), V.lang);
  $('vkeyrow').hidden = p === 'sonicdiar'; $('vkey').value = keys.voice[p] || ''; $('vkey').placeholder = p === 'groq' && keys.ai.groq ? 'Using your Groq AI key' : P.local ? 'Only if your server needs one' : 'Paste your key';
  $('vgetkey').hidden = !P.keys; if (P.keys) $('vgetkey').href = P.keys; $('vgetkey').textContent = `Get your ${P.name} key`;
  $('vregionrow').hidden = !P.region; $('vregion').value = V.region; $('vurlrow').hidden = !P.url; $('vurl').value = V.urls[p] || P.url || ''; $('vmodelrow').hidden = !P.model; $('vmodel').value = V.models[p] || P.model || ''; $('vnote').textContent = P.note || ''; $('autosend').checked = V.autosend;
}
$('vkey').oninput = () => { keys.voice[V.provider] = $('vkey').value.trim(); store.saveKeys(); $('bad').textContent = ''; };
const own = (id, bag, field) => { $(id).oninput = () => { const v = $(id).value.trim(); if (v && v !== VOICES[V.provider][field]) bag[V.provider] = v; else delete bag[V.provider]; save(); }; };
own('vurl', V.urls, 'url'); own('vmodel', V.models, 'model'); $('vregion').oninput = () => { V.region = $('vregion').value.trim(); save(); };
$('autosend').onchange = () => { V.autosend = $('autosend').checked; save(); };
for (const r of all('[name=theme]')) { r.checked = r.value === settings.theme; r.onchange = () => { settings.theme = r.value; theme(r.value); save(); }; }
$('mouse').checked = settings.pauseOnMove; $('mouse').onchange = () => { settings.pauseOnMove = $('mouse').checked; save(); };
function drawAccess() {
  const f = settings.full; $('full').checked = f; $('careful').checked = settings.careful; $('carefulrow').hidden = !f; $('fullwarn').hidden = !f;
  $('access').setAttribute('aria-pressed', f); $('access').lastElementChild.textContent = f ? (settings.careful ? 'Full access: asks only to pay or delete' : 'Full access: never asks') : 'Asks before sending. Tap for full access';
  $('rulesnote').textContent = `${f ? '' : 'Tab Saathi asks before it submits a form, opens a site you didn\'t name, or presses buttons such as Send, Pay or Delete. '}It never types passwords, card numbers or one-time codes.`;
}
const setAccess = (on) => { settings.full = on; save(); drawAccess(); };
$('full').onchange = () => setAccess($('full').checked); $('access').onclick = () => setAccess(!settings.full);
$('careful').onchange = () => { settings.careful = $('careful').checked; save(); drawAccess(); }; drawAccess();
$('remember').checked = settings.remember; $('remember').onchange = () => { settings.remember = $('remember').checked; save(); store.saveKeys(); };

// ---------- usage ----------
function drawUsage() {
  const d = store.dayUse(), total = d.in + d.out, lim = settings.limit, part = lim ? total / lim : 0;
  $('mnow').textContent = num(total); const bar = document.querySelector('.track'); bar.hidden = !lim; bar.style.setProperty('--v', Math.min(1, part)); bar.className = `track${part >= 1 ? ' over' : part >= 0.8 ? ' warn' : ''}`; bar.setAttribute('aria-valuenow', Math.min(100, Math.round(part * 100)));
  $('mleft').textContent = !lim ? 'No daily limit set.' : part >= 1 ? `Over your limit of ${num(lim)}.` : `${part >= 0.8 ? 'Nearly there: ' : ''}${Math.round(part * 100)}% of ${num(lim)}. ${num(lim - total)} left.`;
  $('tiles').replaceChildren(...[['Tokens read', short(d.in)], ['Tokens written', short(d.out)], ['Read from cache', d.in ? `${Math.round(d.cached / d.in * 100)}%` : '0%'], ['Average decision', d.calls ? `${(d.ms / d.calls / 1000).toFixed(1)} s` : 'None yet'], ['Tasks started', num(d.tasks)], ['Voice time', d.voice < 60 ? `${d.voice} s` : `${Math.floor(d.voice / 60)} min ${d.voice % 60} s`]].map(([k, v]) => { const t = el('div'); t.append(el('b', '', v), el('span', '', k)); return t; }));
  const days = [6, 5, 4, 3, 2, 1, 0].map((b) => { const k = store.today(b), u = store.dayUse(k); return { k, b, n: u.in + u.out }; }), max = Math.max(1, ...days.map((x) => x.n));
  $('week').setAttribute('aria-label', `Tokens per day: ${days.map((x) => `${x.k} ${num(x.n)}`).join(', ')}`);
  $('week').replaceChildren(...days.map((x) => { const c = el('div', x.b ? '' : 'now'), i = el('i'); c.tabIndex = 0; c.title = `${x.k}: ${num(x.n)} tokens`; i.style.setProperty('--v', x.n / max); c.append(el('em', '', short(x.n)), i, el('span', '', new Date(`${x.k}T12:00`).toLocaleDateString('en', { weekday: 'short' }))); return c; }));
  const m = Object.entries(d.models).sort((a, b) => b[1] - a[1]); $('bymodel').replaceChildren(...(m.length ? m.map(([k, n]) => { const p = el('p'); p.append(el('span', '', k), el('b', '', short(n))); return p; }) : [el('p', 'hint', 'Nothing yet today.')]));
  if (document.activeElement !== $('limit')) $('limit').value = num(lim);
}
$('limit').oninput = () => { settings.limit = Number($('limit').value.replace(/\D/g, '')) || 0; more = 0; save(); drawUsage(); }; $('limit').onblur = drawUsage;
$('wipe').onclick = async () => { if ($('wipe').dataset.sure) { await store.clearUsage(); delete $('wipe').dataset.sure; $('wipe').textContent = 'Clear usage history'; drawUsage(); } else { $('wipe').dataset.sure = 1; $('wipe').textContent = 'Press again to clear it all'; setTimeout(() => { delete $('wipe').dataset.sure; $('wipe').textContent = 'Clear usage history'; }, 4000); } };
let more = 0; // extra tokens the user agreed to today

// ---------- conversation ----------
let follow = true;
const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 40;
const toEnd = (force) => { if (force) follow = true; if (follow && $('hello').hidden) requestAnimationFrame(() => log.scrollTo({ top: log.scrollHeight, behavior: calm.matches ? 'auto' : 'smooth' })); };
log.addEventListener('wheel', (e) => { if (e.deltaY < 0) follow = false; }, { passive: true }); log.addEventListener('touchmove', () => { follow = false; }, { passive: true });
log.addEventListener('pointerdown', (e) => { if (e.offsetX > log.clientWidth) follow = false; }); log.addEventListener('scroll', () => { if (atEnd()) follow = true; }, { passive: true });
new ResizeObserver(() => toEnd()).observe(log);
const add = (e) => { $('hello').hidden = true; $('feed').append(e); toEnd(); return e; };
const icon = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', '0 0 16 16'); p.setAttribute('d', d); s.append(p); return s; };
/** Shows the model's answer: paragraphs, lists and **bold**, always as text and never as HTML. */
function rich(text) {
  const box = el('div', 'end'); let list = null;
  const inline = (e, t) => { t.split(/(\*\*[^*]+\*\*)/).forEach((x) => e.append(/^\*\*.+\*\*$/.test(x) ? el('strong', '', x.slice(2, -2)) : x)); return e; };
  for (const raw of text.split('\n')) {
    const line = raw.trim(); if (!line) continue;
    const m = line.match(/^(?:([-*•])|(\d+)[.)])\s+(.*)/);
    if (m) { const tag = m[1] ? 'ul' : 'ol'; if (list?.localName !== tag) { list = el(tag); if (m[2]) list.start = Number(m[2]); box.append(list); } list.append(inline(el('li'), m[3])); }
    else { list = null; const h = line.match(/^#{1,4}\s+(.*)/); box.append(h ? el('strong', '', h[1]) : inline(el('p'), line)); }
  }
  return box;
}
const globe = new Orb($('globe')), mini = new Orb($('mini'), 90), wave = new Wave($('wave')); mini.energy = 0.8;
/** A friendly error with one useful button. Technical details stay in the task report. */
let lastTask = '';
function oops(e) {
  const p = anyProblem(e), c = el('div', 'oops'), row = el('div'), body = el('div'); c.setAttribute('role', 'alert'); body.append(el('strong', '', p.title), el('p', '', p.text), row); c.append(icon('M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 1 0 8 1.8M8 5v3.6M8 11v.1'), body);
  const button = (t, f, cls) => { const b = el('button', cls || '', t); b.onclick = () => { row.remove(); f(); }; row.append(b); };
  if (p.fix === 'retry' && lastTask) button('Try again', () => runTask(lastTask), 'main');
  if (p.fix === 'settings') button('Open settings', () => { openSettings('ai'); if (lastTask) offerRetry(); }, 'main');
  if (p.fix === 'retry' && lastTask && ['busy', 'down', 'reach', 'slow', 'muddled', 'other'].includes(p.kind)) button('Change AI', () => { openSettings('ai'); offerRetry(); });
  if (p.fix === 'voice') button('Voice settings', () => openSettings('talk'), 'main');
  if (!row.children.length) row.remove();
  add(c); toEnd(true); if (screen !== 'chat' && screen !== 'settings') show('chat');
}
function offerRetry() { const b = el('button', 'again', 'Try my last task again'); b.onclick = () => { b.remove(); runTask(lastTask); }; add(b); }
const NAMES = { idle: 'Ready', working: 'Working', thinking: 'Thinking', paused: 'Paused', asking: 'Waiting for you' };
let state = 'idle';
function setState(s, why) {
  if (s !== state) { const e = $('state'); e.classList.remove('swap'); void e.offsetWidth; e.classList.add('swap'); }
  state = s; document.body.dataset.s = s; $('state').textContent = NAMES[s];
  fold('bar', s !== 'idle'); $('thinking').classList.toggle('open', s === 'thinking' || s === 'working'); toEnd();
  $('pause').textContent = s === 'paused' ? 'Resume' : 'Pause'; $('pause').disabled = s === 'asking';
  $('go').setAttribute('aria-label', s === 'idle' ? 'Start' : 'Send message'); $('text').placeholder = s === 'idle' ? 'Tell me the task' : s === 'asking' ? 'Type your answer' : 'Change something';
  if (why) add(el('div', 'note', why));
}
let answer = null, openCard = null; // set while a question is open
function card(title, detail) {
  const c = el('div', 'card'); c.setAttribute('role', 'group'); c.append(el('strong', '', title)); if (detail) c.append(el('p', '', detail));
  const row = el('div'); c.append(row); add(c); toEnd(true); setState('asking'); if (screen !== 'chat') show('chat');
  return { row, close(result) { row.replaceWith(el('span', 'small', result)); c.classList.add('shut'); if (state === 'asking') setState('working'); } };
}
const ui = {
  access: () => settings,
  state: setState, phase: (t) => { $('phase').textContent = t; }, say: (t) => add(el('div', 'say', t)), note: (t) => add(el('div', 'note', t)), error: oops, finish: (t) => add(rich(t)),
  step(t) {
    const e = el('div', 'step now'), label = el('span', '', t); e.append(el('i'), label); add(e); $('phase').textContent = 'Working on the page';
    return {
      wait() { e.classList.add('wait'); label.textContent = `${t} (needs your OK)`; },
      end(ok, info) { e.className = `step ${ok ? 'ok' : 'no'}`; e.firstChild.replaceWith(icon(ok ? 'M3 8.5l3.5 3.5L13 4.5' : 'M4 4l8 8M12 4l-8 8')); const m = info.replace(/\s*Use ask_user[^.]*\./, '').replace(/\b(?:textbox|clickable) "/g, '"'); label.textContent = label.title = ok ? m[0].toUpperCase() + m.slice(1) : `${t}: ${m}`; toEnd(); },
    };
  },
  usage: (u) => { store.count({ in: u.in, out: u.out, cached: u.cached || 0, calls: 1, ms: u.ms }, u.model); if (screen === 'usage') drawUsage(); },
  limitHit: () => { const d = store.dayUse(); return settings.limit > 0 && d.in + d.out >= settings.limit + more; },
  allowMore: () => { const d = store.dayUse(); more = d.in + d.out - settings.limit + Math.max(20000, settings.limit * 0.25); },
  confirm: ({ title, detail, yes, no }) => new Promise((ok) => {
    const k = card(title, detail), n = el('button', '', no), y = el('button', 'main', yes), end = (v, t) => { openCard = null; k.close(t); ok(v); };
    n.onclick = () => end(false, `You chose: ${no}`); y.onclick = (e) => { if (e.isTrusted) end(true, `You chose: ${yes}`); };
    k.row.append(y, n); n.focus(); openCard = () => k.close('Stopped');
  }),
  ask: (q) => new Promise((ok) => {
    const k = card(q), d = el('button', 'main', 'Done, continue'), end = (t) => { answer = null; openCard = null; k.close('Answered'); ok(t); };
    d.onclick = () => end('Done.'); k.row.append(d); answer = end; $('text').focus(); openCard = () => { answer = null; k.close('Stopped'); };
  }),
};
const agent = new Agent(ui);
const stop = (why) => { agent.stop(why); openCard?.(); openCard = null; };

async function submit(t) {
  if (!t) return;
  if (!agent.running) { const cfg = store.ai(); if (cfg.missing) return openSettings('ai', cfg.missing); }
  add(el('div', 'me', t)); toEnd(true); if (screen !== 'chat') show('chat');
  if (answer) return answer(t);
  if (agent.running) return agent.steer(t);
  await runTask(t);
}
async function runTask(t) {
  if (agent.running) return;
  const cfg = store.ai(); if (cfg.missing) return openSettings('ai', cfg.missing);
  lastTask = t;
  const fixed = Number(new URLSearchParams(location.search).get('tab')); // for tests: drive a given tab
  const target = fixed ? await chrome.tabs.get(fixed) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!target) return ui.error(new Error('no tab with that id'));
  store.count({ tasks: 1 }); await agent.run(t, target.id, cfg);
}
const typed = () => $('go').classList.toggle('empty', !$('text').value.trim());
$('ask').onsubmit = (e) => { e.preventDefault(); const t = $('text').value.trim(); if (!t) return; $('text').value = ''; typed(); submit(t); };
$('text').addEventListener('input', typed); typed();
$('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('ask').requestSubmit(); } };
$('pause').onclick = () => (state === 'paused' ? agent.resume() : agent.pause('Paused. Press Resume to continue.')); $('stop').onclick = () => stop();
$('new').onclick = () => {
  if (agent.running) return ui.note('Stop the current task first.');
  agent.reset(); agent.words = ''; lastTask = ''; $('text').focus(); const f = $('feed'); f.classList.add('gone');
  setTimeout(() => { if (!agent.running) { f.replaceChildren(); $('hello').hidden = false; follow = true; log.scrollTop = 0; } f.classList.remove('gone'); }, calm.matches ? 0 : 160);
};
addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.defaultPrevented) return; if (agent.running) stop(); else if (screen === 'settings' || screen === 'usage') show('chat'); });
for (const [i, t] of ['Summarise this page in five points', 'Search Wikipedia for the Konkan Railway and tell me when it opened', 'Fill in this form with sample details, but don\'t submit it'].entries()) { const b = el('button', '', t); b.style.setProperty('--i', i); b.onclick = () => { $('text').value = t; typed(); $('text').focus(); }; $('tips').append(b); }

// ---------- voice ----------
const heard = (t, soft) => { $('heard').textContent = t; $('heard').classList.toggle('soft', !!soft); };
const IDLE = { starting: 'Connecting…', listening: 'Listening. Say what you want done.', paused: 'The microphone is off.' };
let wantMic = false;
const COMMANDS = [[/^(stop|stop it|stop now|cancel|ruko|ruk jao|band karo|रुको|रुक जाओ|बंद करो)$/, () => { if (agent.running) stop(); else voice.stop(); }], [/^(stop listening|सुनना बंद करो)$/, () => voice.stop()], [/^(pause|wait|hold on|रुकिए)$/, () => agent.pause('Paused by voice. Say "continue" to go on.')], [/^(continue|resume|go on|carry on|aage badho|जारी रखो|आगे बढ़ो)$/, () => agent.resume()]];
const voice = new Voice({
  state(s) {
    fold('voice', s !== 'off'); $('mic').setAttribute('aria-pressed', s !== 'off'); $('mic').dataset.v = s; $('mic').setAttribute('aria-label', s === 'off' ? 'Talk' : 'Stop listening'); $('mic').title = s === 'off' ? 'Talk' : 'Stop listening';
    $('vpause').textContent = s === 'paused' ? 'Resume mic' : 'Pause mic'; $('vpause').disabled = s === 'starting'; heard(IDLE[s] || '', true); globe.energy = s === 'listening' ? 0.5 : 0; toEnd();
  },
  partial: (t) => { heard(t); $('heard').scrollTop = 1e6; },
  final(t) {
    heard(t); const plain = t.toLowerCase().replace(/[.,!?।"']/g, '').trim(), c = COMMANDS.find(([r]) => r.test(plain));
    if (c && (agent.running || /stop|cancel|ruk|band|रुक|बंद|सुनना/.test(plain))) return c[1]();
    if (V.autosend) submit(t); else { $('text').value = [$('text').value.trim(), t].filter(Boolean).join(' '); typed(); }
  },
  level: (v) => { wave.level = v; }, busy: (b) => { if (b) heard('Writing down what you said…', true); },
  seconds: (n) => store.count({ voice: n }), error: (e) => ui.error(e),
});
async function listen() {
  if (voice.state !== 'off') return voice.stop();
  const c = store.voice(); if (c.missing) return openSettings('talk', c.missing);
  try { await voice.start(c); } catch (e) {
    if (e instanceof MicBlocked) { wantMic = true; ui.note('Allow the microphone in the tab that just opened. I\'ll start listening after that.'); chrome.tabs.create({ url: chrome.runtime.getURL('mic.html') }); } else ui.error(e);
  }
}
$('mic').onclick = listen; $('vstop').onclick = () => voice.stop();
$('vpause').onclick = () => (voice.state === 'paused' ? voice.resume().catch((e) => ui.error(e)) : voice.pause());

chrome.runtime.onMessage.addListener((m, from) => {
  if (from.id !== chrome.runtime.id) return;
  if (m?.td === 'mic-ok' && wantMic) { wantMic = false; if (voice.state === 'off') listen(); return; }
  if (m?.td !== 'user' || !agent.running || !agent.b?.tabs.includes(from.tab?.id)) return;
  if (m.kind === 'esc') stop(); else if (m.kind !== 'move' || settings.pauseOnMove) agent.pause('Paused because you used the page. Press Resume when you\'re ready.');
});
// Nothing unexpected may surface as a technical message.
addEventListener('unhandledrejection', (e) => { e.preventDefault(); console.debug('Tab Saathi:', e.reason); });
show(settings.welcomed ? 'chat' : 'welcome');
