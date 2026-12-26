// Microphone, and one small interface over the speech-to-text services.
// Each engine gets 100 ms blocks of 16 kHz audio and reports partial(text) and final(text).

import { Problem, voiceProblem } from './errors.js';

export const VOICES = {
  deepgram: { name: 'Deepgram', hint: 'Live', keys: 'https://console.deepgram.com', model: 'nova-3' },
  elevenlabs: { name: 'ElevenLabs', hint: 'Live · Scribe', keys: 'https://elevenlabs.io/app/settings/api-keys', model: 'scribe_v2_realtime' },
  sarvam: { name: 'Sarvam', hint: 'Live · Indian languages', keys: 'https://dashboard.sarvam.ai', model: 'saaras:v4' },
  soniox: { name: 'Soniox', hint: 'Live · mixed languages', keys: 'https://console.soniox.com', model: 'stt-rt-v5' },
  azure: { name: 'Azure Speech', hint: 'After each sentence', keys: 'https://portal.azure.com', region: true, note: 'Azure needs one language. With Auto it listens for English (India).' },
  google: { name: 'Google Speech-to-Text', hint: 'After each sentence', keys: 'https://console.cloud.google.com/apis/credentials' },
  groq: { name: 'Groq Whisper', hint: 'After each sentence', keys: 'https://console.groq.com/keys', model: 'whisper-large-v3-turbo' },
  sonicdiar: { name: 'SonicDiar', hint: 'Your own engine, on this computer', local: true, url: 'http://127.0.0.1:8770', note: 'Start own-stt/bridge.py first. Audio stays on this computer.' },
  custom: { name: 'Custom server', hint: 'Any OpenAI-compatible speech address', local: true, url: 'http://localhost:8000/v1', model: 'whisper-1' },
};
export const LANGUAGES = [['auto', 'Auto-detect'], ['hinglish', 'Hindi + English mixed'], ['en', 'English (India)'], ['hi', 'Hindi'], ['mr', 'Marathi'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'], ['gu', 'Gujarati'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi'], ['or', 'Odia'], ['ur', 'Urdu']];
const region = (l) => (l === 'hinglish' ? 'hi-IN' : `${l}-IN`);

export class MicBlocked extends Error {}
const mic = (title, text) => new Problem('mic', { title, text, fix: 'none' });

const b64 = (bytes) => { const u = new Uint8Array(bytes.buffer || bytes, bytes.byteOffset || 0, bytes.byteLength); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const join = (a, b) => (a && b ? `${a} ${b}` : a || b);

/** A WebSocket that keeps audio until it is open, and explains why it closed. */
function socket(name, url, protocols, on, { hello, frame, message, bye }) {
  const ws = new WebSocket(url, protocols); ws.binaryType = 'arraybuffer';
  let wait = [], done = false, opened = false;
  const fail = (m) => { if (!done) { done = true; on.error(voiceProblem(name, m, { opened })); ws.close(); } };
  ws.onopen = () => { opened = true; if (hello) ws.send(hello); for (const c of wait) ws.send(frame(c)); wait = []; on.ready(); };
  ws.onmessage = (e) => { let j; try { j = JSON.parse(e.data); } catch { return; } message(j, fail); };
  ws.onclose = (e) => fail(`closed ${e.code} ${e.reason}`);
  return {
    send(c) { if (ws.readyState === 1) ws.send(frame(c)); else if (ws.readyState === 0 && wait.length < 100) wait.push(c); },
    close() { done = true; if (ws.readyState === 1 && bye != null) ws.send(bye); ws.close(); },
  };
}

const ENGINES = {
  deepgram(c, on) {
    const q = new URLSearchParams({ model: c.model, language: /auto|hinglish/.test(c.lang) ? 'multi' : c.lang === 'en' ? 'en-IN' : c.lang, encoding: 'linear16', sample_rate: '16000', channels: '1', interim_results: 'true', smart_format: 'true', endpointing: '500', utterance_end_ms: '1200' });
    let said = '';
    const end = () => { if (said) on.final(said); said = ''; };
    return socket('Deepgram', `${c.url || 'wss://api.deepgram.com'}/v1/listen?${q}`, ['token', c.key], on, {
      frame: (x) => x, bye: '{"type":"CloseStream"}',
      message(m) {
        if (m.type === 'UtteranceEnd') return end();
        if (m.type !== 'Results') return;
        const t = m.channel?.alternatives?.[0]?.transcript || '';
        if (m.is_final) { said = join(said, t); if (m.speech_final) end(); else if (said) on.partial(said); } else if (t) on.partial(join(said, t));
      },
    });
  },
  async elevenlabs(c, on) {
    const api = c.url || 'https://api.elevenlabs.io';
    const r = await fetch(`${api}/v1/single-use-token/realtime_scribe`, { method: 'POST', headers: { 'xi-api-key': c.key } }).catch(() => null);
    if (!r?.ok) throw voiceProblem('ElevenLabs', await r?.text().catch(() => ''), { status: r?.status, opened: false });
    const { token } = await r.json();
    const q = new URLSearchParams({ model_id: c.model, token, audio_format: 'pcm_16000', commit_strategy: 'vad', vad_silence_threshold_secs: '0.9' });
    if (!/auto|hinglish/.test(c.lang)) q.set('language_code', c.lang);
    return socket('ElevenLabs', `${api.replace(/^http/, 'ws')}/v1/speech-to-text/realtime?${q}`, [], on, {
      frame: (x) => JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: b64(x), commit: false, sample_rate: 16000 }),
      message(m, fail) {
        if (m.message_type === 'partial_transcript') { if (m.text?.trim()) on.partial(m.text.trim()); }
        else if (m.message_type === 'committed_transcript') { if (m.text?.trim()) on.final(m.text.trim()); }
        else if (m.error || /error|exceeded|invalid|unaccepted|limited/.test(m.message_type || '')) fail(`${m.message_type} ${m.error || ''}`);
      },
    });
  },
  async sarvam(c, on) {
    const base = c.url || 'wss://api.sarvam.ai';
    const q = new URLSearchParams({ language_code: c.lang === 'auto' ? 'auto' : region(c.lang), model: c.model, sample_rate: '16000', encoding: 'linear16', silence_duration_ms: '900' });
    if (c.lang === 'hinglish') q.set('mode', 'codemix');
    // Its key goes in a header. Only Chrome's request rules can add one to a WebSocket.
    const rule = { id: 71, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'api-subscription-key', operation: 'set', value: c.key }] }, condition: { urlFilter: `|${base}/speech-to-text-realtime/`, resourceTypes: ['websocket'], initiatorDomains: [chrome.runtime.id] } };
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [71], addRules: [rule] });
    const clear = () => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [71] }).catch(() => {});
    const s = socket('Sarvam', `${base}/speech-to-text-realtime/ws?${q}`, [], { ...on, ready: () => { clear(); on.ready(); }, error: (m) => { clear(); on.error(m); } }, {
      frame: (x) => x, bye: '{"event":"end"}',
      message(m, fail) {
        const e = m.event || m.type;
        if (e === 'transcript.partial') { if (m.text?.trim()) on.partial(m.text.trim()); }
        else if (e === 'transcript.final') { if (m.text?.trim()) on.final(m.text.trim()); }
        else if (e === 'error' && m.is_fatal !== false) fail(`${m.status_code || ''} ${m.code || ''} ${m.message || ''}`);
      },
    });
    return { ...s, close() { clear(); s.close(); } };
  },
  soniox(c, on) {
    let said = '';
    const hello = { model: c.model, audio_format: 'pcm_s16le', sample_rate: 16000, num_channels: 1, enable_endpoint_detection: true };
    if (c.lang !== 'auto') hello.language_hints = c.lang === 'hinglish' ? ['hi', 'en'] : [c.lang];
    return socket('Soniox', c.url || 'wss://stt-rt.soniox.com/transcribe-websocket', ['soniox-api-key', c.key], on, {
      hello: JSON.stringify(hello), frame: (x) => x, bye: '',
      message(m, fail) {
        if (m.error_code) return fail(`${m.error_code} ${m.error_type || ''} ${m.error_message || ''}`);
        let live = '', end = false;
        for (const t of m.tokens || []) { if (t.text === '<end>') end = true; else if (t.is_final) said += t.text; else live += t.text; }
        if (end) { const t = said.trim(); said = ''; if (t) on.final(t); } else if ((said + live).trim()) on.partial((said + live).trim());
      },
    });
  },
  azure: (c, on) => sentences(on, async (wav) => {
    if (!/^[a-z0-9]+$/.test(c.region || '') && !c.url) throw new Problem('voice', { title: 'Add your Azure region', text: 'Enter it in Settings, such as centralindia.', fix: 'voice' });
    const base = c.url || `https://${c.region}.stt.speech.microsoft.com`;
    const j = await post(`${base}/speech/recognition/conversation/cognitiveservices/v1?language=${c.lang === 'auto' ? 'en-IN' : region(c.lang)}&format=simple`, { headers: { 'Ocp-Apim-Subscription-Key': c.key, 'content-type': 'audio/wav; codecs=audio/pcm; samplerate=16000', accept: 'application/json' }, body: wav }, 'Azure');
    return j.DisplayText;
  }),
  google: (c, on) => sentences(on, async (wav, pcm) => {
    const main = c.lang === 'auto' ? 'en-IN' : region(c.lang), more = c.lang === 'auto' ? ['hi-IN', 'mr-IN', 'ta-IN'] : c.lang === 'hinglish' ? ['en-IN'] : [];
    const j = await post(`${c.url || 'https://speech.googleapis.com'}/v1p1beta1/speech:recognize`, { headers: { 'content-type': 'application/json', 'x-goog-api-key': c.key }, body: JSON.stringify({ config: { encoding: 'LINEAR16', sampleRateHertz: 16000, languageCode: main, ...(more.length ? { alternativeLanguageCodes: more } : {}), enableAutomaticPunctuation: true }, audio: { content: b64(pcm) } }) }, 'Google');
    return (j.results || []).map((r) => r.alternatives?.[0]?.transcript || '').join(' ');
  }),
  groq: (c, on) => whisper({ ...c, url: c.url || 'https://api.groq.com/openai/v1' }, on, 'Groq'),
  custom: (c, on) => whisper(c, on, 'Your speech server'),
};
function whisper(c, on, name) {
  return sentences(on, async (wav) => {
    const f = new FormData(); f.append('file', wav, 'speech.wav'); f.append('model', c.model); f.append('response_format', 'json');
    if (!/auto|hinglish/.test(c.lang)) f.append('language', c.lang);
    const url = c.url.replace(/\/+$/, '');
    return (await post(/\/transcriptions$/.test(url) ? url : `${url}/audio/transcriptions`, { headers: c.key ? { authorization: `Bearer ${c.key}` } : {}, body: f }, name)).text;
  });
}
async function post(url, init, name) {
  let r, t; try { r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(30000), ...init }); t = await r.text(); } catch (e) { throw voiceProblem(name, e.message, { local: /^http:/.test(url) }); }
  if (!r.ok) throw voiceProblem(name, t, { status: r.status });
  try { return JSON.parse(t); } catch { return {}; }
}
function wavOf(pcm) {
  const h = new DataView(new ArrayBuffer(44)), w = (o, s) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); w(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, 16000, true); h.setUint32(28, 32000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, pcm.byteLength, true);
  return new Blob([h, pcm], { type: 'audio/wav' });
}
/** For services without live results: finds each sentence by loudness and sends it when it ends. */
function sentences(on, recognise) {
  let before = [], talk = null, loud = 0, quiet = 0, floor = 0.006, closed = false, chain = Promise.resolve();
  const send = (blocks) => {
    const pcm = new Int16Array(blocks.length * 1600); blocks.forEach((b, i) => pcm.set(b, i * 1600));
    on.busy(true);
    chain = chain.then(() => recognise(wavOf(pcm), pcm)).then((t) => { if (!closed && t?.trim()) on.final(t.trim()); }, (e) => { if (!closed) on.error(e instanceof Problem ? e : voiceProblem('Your voice provider', e.message)); }).finally(() => { if (!closed) on.busy(false); });
  };
  queueMicrotask(on.ready);
  return {
    send(b, rms) {
      const speaking = rms > Math.max(0.012, floor * 3);
      if (!talk) {
        if (!speaking) floor = floor * 0.95 + rms * 0.05;
        before.push(b); if (before.length > 4) before.shift();
        loud = speaking ? loud + 1 : 0; if (loud >= 2) { talk = before; before = []; quiet = 0; }
        return;
      }
      talk.push(b); quiet = speaking ? 0 : quiet + 1;
      if (quiet >= 9 || talk.length >= 280) { const t = talk; talk = null; loud = 0; send(t); }
    },
    close() { closed = true; },
  };
}

/** The user's own engine: it listens to the microphone itself and streams text back, one JSON per line. */
async function sonicdiar(c, on) {
  const ctl = new AbortController(); let r;
  try { r = await fetch(`${c.url.replace(/\/+$/, '')}/listen`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-tab-saathi': '1' }, body: JSON.stringify({ language: c.lang }), signal: ctl.signal }); }
  catch { throw voiceProblem('SonicDiar', '', { local: true }); }
  if (!r.ok) { const raw = await r.text().catch(() => ''); throw r.status === 409 ? new Problem('voice', { title: 'SonicDiar is still busy', text: 'Wait a few seconds, then press the microphone again.', fix: 'none', raw }) : new Problem('voice', { title: 'SonicDiar couldn\'t start', text: 'Check that its models are downloaded and your microphone is connected.', fix: 'none', raw }); }
  (async () => {
    const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
    try {
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += value; const lines = buf.split('\n'); buf = lines.pop();
        for (const l of lines) {
          if (!l.trim()) continue; const m = JSON.parse(l);
          if (m.type === 'ready') on.ready(); else if (m.type === 'partial') on.partial(m.text); else if (m.type === 'final') { if (m.text.trim()) on.final(m.text.trim()); }
          else if (m.type === 'level') on.level(m.level); else if (m.type === 'error') return on.error(mic('No microphone found', 'Connect a microphone, then try again.'));
        }
      }
      if (!ctl.signal.aborted) on.error(voiceProblem('SonicDiar', 'ended'));
    } catch { if (!ctl.signal.aborted) on.error(voiceProblem('SonicDiar', 'lost')); }
  })();
  return { send() {}, close() { ctl.abort(); } };
}

export class Voice {
  /** on: state(s), partial(t), final(t), level(0..1), error(Problem), seconds(n) */
  constructor(on) { this.on = on; this.state = 'off'; }
  set(s) { if (this.state !== s) { this.state = s; this.on.state(s); } }

  async start(cfg) {
    if (this.state !== 'off' && this.state !== 'paused') return;
    this.cfg = cfg; this.set('starting'); const run = this.run = {};
    const live = () => this.run === run;
    const on = {
      ready: () => live() && this.set('listening'),
      partial: (t) => live() && this.on.partial(t), final: (t) => live() && this.on.final(t),
      level: (v) => live() && this.on.level(v), busy: (b) => live() && this.on.busy?.(b),
      error: (m) => { if (live()) { this.stop(); this.on.error(m); } },
    };
    try {
      if (cfg.provider !== 'sonicdiar') await this.openMic(run);
      if (!live()) return;
      const e = await (cfg.provider === 'sonicdiar' ? sonicdiar(cfg, on) : ENGINES[cfg.provider](cfg, on));
      if (!live()) return e.close();
      this.engine = e;
      this.clock = setInterval(() => { if (this.state === 'listening') this.on.seconds(1); }, 1000);
    } catch (e) { if (live()) { this.stop(); throw e; } }
  }
  async openMic(run) {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { throw e.name === 'NotFoundError' ? mic('No microphone found', 'Connect a microphone, then try again.') : e.name === 'NotReadableError' ? mic('Your microphone is busy', 'Another app is using it. Close that app, then try again.') : new MicBlocked('Chrome needs your permission to use the microphone.'); }
    if (this.run !== run) return stream.getTracks().forEach((t) => t.stop());
    this.stream = stream; this.audio = new AudioContext({ sampleRate: 16000 });
    await this.audio.audioWorklet.addModule(chrome.runtime.getURL('lib/worklet.js'));
    if (this.run !== run) return;
    const n = new AudioWorkletNode(this.audio, 'mic');
    n.port.onmessage = ({ data }) => { if (this.run !== run) return; this.on.level(Math.min(1, data.rms * 9)); this.engine?.send(data.pcm, data.rms); };
    this.audio.createMediaStreamSource(stream).connect(n); await this.audio.resume();
  }
  release() {
    this.run = null; clearInterval(this.clock); this.engine?.close(); this.engine = null;
    this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.audio?.close().catch(() => {}); this.audio = null; this.on.level(0);
  }
  /** Pausing lets go of the microphone completely, so nothing is heard or sent. */
  pause() { if (this.state === 'listening' || this.state === 'starting') { this.release(); this.set('paused'); } }
  resume() { return this.start(this.cfg); }
  stop() { if (this.state === 'off') return; this.release(); this.set('off'); }
}
