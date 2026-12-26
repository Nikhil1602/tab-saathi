import { aiProblem, kindOf, waitFor } from './errors.js';
// One small interface over the providers' different tool-calling formats.
// History is a list of { role:'user', text, page?, image? } | { role:'assistant', raw } |
// { role:'tool', results:[{ id, text }], page?, image? }. Only the newest page and picture are
// sent: older ones are out of date and would slow every request down.

export const PROVIDERS = {
  anthropic: { name: 'Anthropic', hint: 'Claude', base: 'https://api.anthropic.com/v1', keys: 'https://platform.claude.com/settings/keys', models: ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'] },
  openai: { name: 'OpenAI', hint: 'GPT', base: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys', models: ['gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.1-sol'] },
  google: { name: 'Google', hint: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey', models: ['gemini-3.8-flash'] },
  groq: { name: 'Groq', hint: 'Very fast open models', base: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys', models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'] },
  deepseek: { name: 'DeepSeek', hint: 'Open models', base: 'https://api.deepseek.com', keys: 'https://platform.deepseek.com/api_keys', models: ['deepseek-v4-flash', 'deepseek-v4-pro'] },
  mistral: { name: 'Mistral', hint: 'Open and hosted models', base: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys', models: ['mistral-medium-latest', 'mistral-small-latest'] },
  huggingface: { name: 'Hugging Face', hint: 'Many open models, one token', base: 'https://router.huggingface.co/v1', keys: 'https://huggingface.co/settings/tokens', models: ['openai/gpt-oss-120b'] },
  openrouter: { name: 'OpenRouter', hint: 'Almost every model, one key', base: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys', models: ['openai/gpt-6.1-terra', 'openai/gpt-oss-120b', 'deepseek/deepseek-v4-flash'] },
  ollama: { name: 'Ollama', hint: 'Open models on this computer', base: 'http://localhost:11434/v1', local: true, models: [], note: 'Start Ollama with OLLAMA_ORIGINS=chrome-extension://* so it accepts this extension. Choose a model that supports tools.' },
  custom: { name: 'Custom server', hint: 'Any OpenAI-compatible address', base: 'http://localhost:1234/v1', local: true, models: [], note: 'For LM Studio, vLLM, Together and others. The model must support tools.' },
};

/** The models this key can use. Also serves as the "is my key right?" check. */
export async function listModels({ provider, base, key }) {
  const url = (base || PROVIDERS[provider].base).replace(/\/+$/, ''), { name, local } = PROVIDERS[provider];
  const headers = provider === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } : key ? { authorization: `Bearer ${key}` } : {};
  let res; try { res = await fetch(url + '/models' + (provider === 'anthropic' ? '?limit=100' : ''), { headers, signal: AbortSignal.timeout(15000) }); }
  catch (e) { throw aiProblem(!navigator.onLine ? 'offline' : local ? 'local' : 'reach', name, { raw: e.message }); }
  const text = await res.text().catch(() => '');
  if (!res.ok) { const k = kindOf(res.status, text); throw aiProblem(k === 'denied' ? 'key' : k === 'model' ? 'other' : k, name, { raw: text, status: res.status, wait: waitFor(res, text) }); }
  let j = {}; try { j = JSON.parse(text); } catch {} const list = Array.isArray(j) ? j : j.data || j.models || [];
  return [...new Set(list.map((m) => String(m.id || m.name || '').replace(/^models\//, '')))]
    .filter((m) => m && !/whisper|tts|embed|moderation|transcri|dall-e|imagen|veo|guard|orpheus|rerank|ocr|realtime|speech/i.test(m)).sort();
}

const blind = new Set(); // models that turned out not to accept pictures
const STALE = '(An older view of the page was here.)';

// How much page text to send, in characters. Groq's plans count tokens by the minute, so it starts
// smaller there; for any model it shrinks when the service says a request was too large.
const room = new Map();
const roomFor = (p, id) => room.get(id) || (p === 'groq' ? 7000 : 0);

/** Shortens a page: long text first, then keeps boxes to type in, then everything else in order. */
export function fitPage(page, max) {
  if (!max || page.length <= max) return page;
  const lines = page.split('\n').map((l) => { const n = /^\s*\[\d+\]/.test(l) ? 150 : /^(#|Address|Title|<|Tabs)/.test(l) ? 200 : 90; return l.length > n ? `${l.slice(0, n)}…` : l; });
  if (lines.join('\n').length <= max) return lines.join('\n');
  const rank = (l) => (/^(<|Address|Title|Tabs|-- )/.test(l) ? 0 : /^\s*\[\d+\] (textbox|combobox|searchbox)/.test(l) ? 1 : /^\s*\[\d+\]|^#/.test(l) ? 2 : 3);
  const keep = new Set(); let left = max - 60;
  for (const r of [0, 1, 2, 3]) for (let i = 0; i < lines.length; i++) if (rank(lines[i]) === r && lines[i].length < left) { keep.add(i); left -= lines[i].length + 1; }
  return lines.filter((_, i) => keep.has(i)).join('\n').replace(/\n<\/page>/, '\n(shortened; scroll to see more)\n</page>');
}
/** With little room, only the request and the latest steps are sent. Calls stay with their results. */
function fitHistory(history, max) {
  if (!max) return history;
  let h = history; const turns = history.flatMap((x, i) => (x.role === 'assistant' ? [i] : [])), keep = max < 4000 ? 2 : 5;
  const asked = history.findLastIndex((x) => x.role === 'user' && /^The user's request:/.test(x.text || ''));
  if (turns.length > keep) { const from = turns[turns.length - keep]; h = [...(asked >= 0 && asked < from ? [{ ...history[asked], page: null, image: null, text: `${history[asked].text}\n(Some earlier steps are left out here.)` }] : [{ role: 'user', text: '(Earlier steps are left out here.)' }]), ...history.slice(from)]; }
  return h.map((x) => (x.page ? { ...x, page: fitPage(x.page, max) } : x));
}

/** onWait(seconds left, provider name) is called every second while waiting for a limit to pass. */
export async function callModel({ settings, system, tools, history, signal, onWait }) {
  const p = settings.provider, { name, local } = PROVIDERS[p], base = (settings.base || PROVIDERS[p].base).replace(/\/+$/, '');
  const fmt = p === 'anthropic' ? anthropic : p === 'openai' ? openai : chat, id = `${p}|${settings.model}`;
  const noPictures = (hs) => hs.map((h) => (h.image ? { ...h, image: null, text: [h.text, '(This model can\'t receive pictures. Work from the page text; don\'t use look or click_at.)'].filter(Boolean).join('\n') } : h));
  const drop = new Set(); let newlyBlind = false;
  const build = () => {
    const hs = fitHistory(blind.has(id) ? noPictures(history) : history, roomFor(p, id)), r = fmt.request({ settings, system, tools, history: hs });
    const body = { ...r.body }; for (const k of drop) delete body[k]; return { ...r, body, sees: hs.some((h) => h.image), page: Math.max(0, ...hs.map((h) => h.page?.length || 0)) };
  };
  let waits = 0, waited = 0, glitches = 0, muddles = 0, cuts = 0;
  const wait = async (sec) => { waited += sec; for (let left = Math.ceil(sec); left > 0; left--) { onWait?.(left, name); await pause(1000, signal); } onWait?.(0, name); };
  for (;;) {
    const req = build(); let res, text;
    try {
      const limit = AbortSignal.timeout(120000);
      res = await fetch(base + req.path, { method: 'POST', headers: { 'content-type': 'application/json', ...req.headers }, body: JSON.stringify(req.body), signal: signal ? AbortSignal.any([signal, limit]) : limit });
      text = await res.text();
    } catch (e) {
      if (signal?.aborted) throw e;
      if (e.name === 'TimeoutError') throw aiProblem('slow', name, { raw: e.message });
      if (!navigator.onLine) throw aiProblem('offline', name, { raw: e.message });
      if (glitches++ < 2) { await pause(1000 * glitches, signal); continue; }
      throw aiProblem(local ? 'local' : 'reach', name, { raw: e.message });
    }
    if (res.ok) {
      let json; try { json = JSON.parse(text); } catch { if (glitches++ < 2) { await pause(800, signal); continue; } throw aiProblem('down', name, { raw: text, status: res.status }); }
      if (!json.error) { const out = fmt.parse(json, p); return { ...out, calls: tidy(out.calls), blind: newlyBlind }; }
      res = { ok: false, status: Number(json.error.code) || 500, headers: res.headers }; // some routers report errors inside a normal reply
    }
    const { status } = res; let msg = text; try { const j = JSON.parse(text); msg = (Array.isArray(j) ? j[0] : j).error?.message || text; } catch {}
    if (status === 400) {
      const odd = req.optional && !drop.has(req.optional) && req.body[req.optional] && /effort|output_config|reasoning|thinking/i.test(msg) ? req.optional : req.body.tool_choice && /tool_choice|tool choice/i.test(msg) ? 'tool_choice' : null;
      if (odd) { drop.add(odd); continue; } // the model doesn't know this setting: ask again without it
      if (/tool_use_failed|failed_generation|failed to call a function|tool call validation|did not match schema|parse tool call/i.test(text)) { if (muddles++ < 3) { await pause(250, signal); continue; } throw aiProblem('muddled', name, { raw: text, status }); }
    }
    if (req.sees && !blind.has(id) && [400, 404, 415, 422].includes(status) && /image|vision|multimodal|modalit|content.*(string|type)|unsupported.*content/i.test(msg)) { blind.add(id); newlyBlind = true; continue; }
    const kind = kindOf(status, text), sec = waitFor(res, text), fail = () => aiProblem(kind, name, { wait: sec, model: settings.model, raw: text, status });
    if (kind === 'big') {
      const now = req.page || 0, m = text.match(/limit[^\d]{0,12}([\d,]+)[^]{0,40}?requested[^\d]{0,12}([\d,]+)/i), n = (x) => Number(x.replace(/,/g, ''));
      const next = m ? Math.min(now * 0.8, now - (n(m[2]) - n(m[1]) * 0.85) * 3.2) : now / 2;
      if (cuts++ < 5 && now > 1300) { room.set(id, Math.max(1200, Math.round(next))); continue; }
      throw fail();
    }
    if (kind === 'busy') {
      const s = sec ?? Math.min(30, 4 * 2 ** waits);
      if (s > 90 || waits++ >= 8 || waited > 240) throw fail();
      await wait(s + 0.5); continue;
    }
    if (kind === 'down' && glitches++ < 3) { await pause(1500 * 2 ** glitches, signal); continue; }
    throw fail();
  }
}

function pause(ms, signal) {
  return new Promise((ok, no) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
  });
}
const parseArgs = (s) => { if (s && typeof s === 'object') return s; try { return JSON.parse(s || '{}'); } catch { return { _bad: true }; } };
const TOOL = /^(?:functions[.:])?(act|look|ask_user|done)\b/;
/** Some open models write the call as text, or add stray marks to its name. */
const tidy = (calls) => calls.map((c) => ({ ...c, name: (String(c.name).match(TOOL) || [0, c.name])[1] }));
function latest(history) {
  let page = -1, image = -1;
  history.forEach((h, i) => { if (h.page) page = i; if (h.image) image = i; });
  return { page, image: image >= page ? image : -1 };
}
const pageText = (h, i, l) => (h.page ? (i === l.page ? h.page : STALE) : '');

const anthropic = {
  request({ settings, system, tools, history }) {
    const l = latest(history), messages = [];
    const add = (role, content) => { const m = messages.at(-1); if (m?.role === role) m.content.push(...content); else messages.push({ role, content: [...content] }); };
    history.forEach((h, i) => {
      if (h.role === 'assistant') return add('assistant', h.raw);
      const c = [];
      if (h.role === 'tool') for (const r of h.results) c.push({ type: 'tool_result', tool_use_id: r.id, content: r.text });
      if (h.text) c.push({ type: 'text', text: h.text });
      const pg = pageText(h, i, l); if (pg) c.push({ type: 'text', text: pg });
      if (h.image && i === l.image) c.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: h.image } });
      add('user', c);
    });
    return {
      path: '/messages', optional: 'output_config',
      headers: { 'x-api-key': settings.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: {
        model: settings.model, max_tokens: 8000, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
        messages, output_config: { effort: 'low' },
      },
    };
  },
  parse(j) {
    const u = j.usage || {}, content = j.content || [];
    return {
      raw: content, text: content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim(),
      calls: content.filter((c) => c.type === 'tool_use').map((c) => ({ id: c.id, name: c.name, args: c.input || {} })),
      cut: j.stop_reason === 'max_tokens',
      usage: { in: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), out: u.output_tokens || 0, cached: u.cache_read_input_tokens || 0 },
    };
  },
};

const openai = {
  request({ settings, system, tools, history }) {
    const l = latest(history), input = [];
    history.forEach((h, i) => {
      if (h.role === 'assistant') return input.push(...h.raw);
      if (h.role === 'tool') for (const r of h.results) input.push({ type: 'function_call_output', call_id: r.id, output: r.text });
      const c = [];
      if (h.text) c.push({ type: 'input_text', text: h.text });
      const pg = pageText(h, i, l); if (pg) c.push({ type: 'input_text', text: pg });
      if (h.image && i === l.image) c.push({ type: 'input_image', image_url: `data:image/jpeg;base64,${h.image}`, detail: 'high' });
      if (c.length) input.push({ role: 'user', content: c });
    });
    return {
      path: '/responses', optional: 'reasoning', headers: { authorization: `Bearer ${settings.key}` },
      body: {
        model: settings.model, instructions: system, input, store: false, include: ['reasoning.encrypted_content'],
        reasoning: { effort: 'low' }, tool_choice: 'required', tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: false })),
      },
    };
  },
  parse(j) {
    const o = j.output || [];
    return {
      raw: o, text: o.filter((x) => x.type === 'message').flatMap((x) => x.content || []).map((c) => c.text || c.refusal || '').join('\n').trim(),
      calls: o.filter((x) => x.type === 'function_call').map((x) => ({ id: x.call_id, name: x.name, args: parseArgs(x.arguments) })),
      cut: j.status === 'incomplete', usage: { in: j.usage?.input_tokens || 0, out: j.usage?.output_tokens || 0, cached: j.usage?.input_tokens_details?.cached_tokens || 0 },
    };
  },
};

const chat = {
  request({ settings, system, tools, history }) {
    const l = latest(history), messages = [{ role: 'system', content: system }];
    history.forEach((h, i) => {
      if (h.role === 'assistant') return messages.push(h.raw);
      if (h.role === 'tool') for (const r of h.results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.text });
      const t = [h.text, pageText(h, i, l)].filter(Boolean).join('\n\n');
      if (h.image && i === l.image && settings.provider === 'mistral' && messages.at(-1).role === 'tool') messages.push({ role: 'assistant', content: 'Here is the picture I asked for.' });
      if (h.image && i === l.image) messages.push({ role: 'user', content: [{ type: 'text', text: t || 'The picture:' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${h.image}` } }] });
      // Some services refuse a user message straight after a tool result, so the page rides along with it.
      else if (t && messages.at(-1).role === 'tool') messages[messages.length - 1] = { ...messages.at(-1), content: `${messages.at(-1).content}\n\n${t}` };
      else if (t) messages.push({ role: 'user', content: t });
    });
    return {
      path: '/chat/completions', optional: 'reasoning_effort', headers: settings.key ? { authorization: `Bearer ${settings.key}` } : {},
      body: {
        model: settings.model, messages, tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
        ...(settings.provider === 'google' || (settings.provider === 'groq' && /gpt-oss/.test(settings.model)) ? { reasoning_effort: 'low' } : {}),
        // Every reply should be a step (done and ask_user are tools too), so models can't just talk about acting.
        ...(['groq', 'google', 'mistral', 'openrouter'].includes(settings.provider) ? { tool_choice: 'required' } : {}),
      },
    };
  },
  parse(j, provider) {
    const m = j.choices?.[0]?.message;
    if (!m) return { raw: { role: 'assistant', content: '' }, text: '', calls: [], usage: { in: 0, out: 0 } };
    // Only what each service wants back: Gemini keeps thought signatures inside tool_calls,
    // DeepSeek and OpenRouter need their reasoning returned, and others refuse unknown fields.
    const said = typeof m.content === 'string' ? m.content : (m.content || []).map((c) => c.text || '').join('');
    const raw = { role: 'assistant', content: said || (m.tool_calls?.length && provider !== 'mistral' ? null : '') };
    if (m.tool_calls?.length) raw.tool_calls = m.tool_calls;
    if (provider === 'google' && m.extra_content) raw.extra_content = m.extra_content;
    if (['deepseek', 'custom', 'openrouter'].includes(provider) && m.reasoning_content != null) raw.reasoning_content = m.reasoning_content;
    if (provider === 'openrouter' && m.reasoning_details) raw.reasoning_details = m.reasoning_details;
    return {
      raw, text: said.trim(),
      calls: (m.tool_calls || []).map((c) => ({ id: c.id, name: c.function.name, args: parseArgs(c.function.arguments) })),
      cut: j.choices[0].finish_reason === 'length', usage: { in: j.usage?.prompt_tokens || 0, out: j.usage?.completion_tokens || 0, cached: j.usage?.prompt_tokens_details?.cached_tokens || j.usage?.prompt_cache_hit_tokens || 0 },
    };
  },
};
