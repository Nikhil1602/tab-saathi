// Turns anything that can go wrong into words a user can act on. The technical text is kept
// aside for "Copy task report" and is never shown.

/** title and text are for the user; fix is the button to offer; raw is only for the report. */
export class Problem extends Error {
  constructor(kind, { title, text, fix = 'retry', raw = '', status = 0 }) { super(text); Object.assign(this, { kind, title, text, fix, status, raw: scrub(raw) }); }
}
export const scrub = (s) => String(s || '').replace(/\b(sk|gsk|hf|key|xai|AIza|org|proj)[-_][\w-]{6,}/gi, '$1_…').replace(/AIza[\w-]{10,}/g, 'AIza…').replace(/Bearer\s+\S+/gi, 'Bearer …').slice(0, 600);

export function howLong(sec) {
  if (sec < 90) return `${Math.max(1, Math.ceil(sec))} seconds`;
  if (sec < 5400) return `${Math.round(sec / 60)} minutes`;
  return sec < 129600 ? `${Math.round(sec / 3600)} hours` : `${Math.round(sec / 86400)} days`;
}
/** Seconds a service asks us to wait, from its header or its wording; null if it doesn't say. */
export function waitFor(res, text) {
  const h = res?.headers?.get?.('retry-after');
  if (h) { const n = Number(h); if (n >= 0) return n; const d = Date.parse(h); if (d) return Math.max(0, (d - Date.now()) / 1000); }
  const m = String(text).match(/(?:try again|retry|reset)[^.\d]{0,40}?((?:\d+(?:\.\d+)?\s*(?:ms|h|m|s)[a-z]*\s*)+)/i) || String(text).match(/"retryDelay":\s*"((?:\d+(?:\.\d+)?s))"/);
  if (!m) return null;
  let s = 0; for (const [, n, u] of m[1].matchAll(/(\d+(?:\.\d+)?)\s*(ms|h|m|s)/gi)) s += n * { ms: 0.001, s: 1, m: 60, h: 3600 }[u.toLowerCase()];
  return s;
}

/** What kind of trouble an AI service's answer means. */
export function kindOf(status, t) {
  if (/insufficient_quota|insufficient.{0,12}(balance|credit|fund)|credit balance|exceeded your current quota.{0,40}billing|payment required|out of credits|billing_hard_limit|account.{0,20}not active/i.test(t) && !/per (minute|day)|PerDay|PerMinute|free_tier/i.test(t)) return 'credit';
  if (status === 402) return 'credit';
  if (status === 401 || /invalid.{0,6}api.?key|incorrect api key|api key not valid|authentication_error/i.test(t)) return 'key';
  if (status === 413 || /request too large|context.{0,12}(length|window)|maximum context|too many (input )?tokens|prompt is too long|reduce (the length|your message)|input.{0,20}exceeds/i.test(t)) return 'big';
  if (status === 429 || /rate.?limit|too many requests|resource_exhausted/i.test(t)) return /per day|\b[TR]PD\b|PerDay|daily/i.test(t) ? 'day' : 'busy';
  if (/(tools?|function.?call\w*).{0,40}(not (supported|available|enabled)|unsupported)|(not|n't) support.{0,30}(tool|function)|no endpoints found.{0,40}tool/i.test(t)) return 'tools';
  if (status === 404 || /model.{0,60}(not found|does not exist|not exist|decommissioned|no longer|deprecated|unknown)|unknown model|invalid model/i.test(t)) return 'model';
  if (status === 403) return 'denied';
  if (/content.?(policy|filter)|safety|flagged/i.test(t)) return 'refused';
  if (status >= 500) return 'down';
  return 'other';
}
export function aiProblem(kind, name, { wait = null, model = '', raw = '', status = 0 } = {}) {
  const P = {
    credit: ['Your AI credit has run out', `Add credit to your ${name} account, or switch to another AI provider.`, 'settings'],
    key: ['Your API key isn\'t working', `${name} didn't accept the key. Check it in Settings, or create a new one.`, 'settings'],
    big: ['This page is too long for this AI model', 'Try a shorter page, or choose a model that can read more.', 'settings'],
    busy: ['Your AI needs a short break', `You've sent a lot in a short time.${wait ? ` Try again in about ${howLong(wait)}.` : ' Wait a minute, then try again.'}`, 'retry'],
    day: ['You\'ve used up today\'s AI allowance', `${name} will let you continue${wait ? ` in about ${howLong(wait)}` : ' later'}. To keep going now, switch to another AI provider or upgrade your ${name} plan.`, 'settings'],
    tools: ['This AI model can\'t control a browser', 'Choose a different model in Settings.', 'settings'],
    model: ['This AI model isn\'t available', `${model ? `"${model}" may have been renamed or retired. ` : ''}Choose another model in Settings.`, 'settings'],
    denied: ['Your account can\'t use this', `${name} doesn't allow this model for your account or country. Choose another model or provider.`, 'settings'],
    refused: ['The AI declined this request', 'Try saying it another way.', 'none'],
    down: [`${name} is having trouble`, 'It\'s not something you did. Try again in a minute, or switch to another AI provider.', 'retry'],
    offline: ['You\'re offline', 'Check your internet connection, then try again.', 'retry'],
    reach: [`Can't connect to ${name}`, 'Check your internet connection, then try again.', 'retry'],
    local: [`${name} isn't running`, 'Start it on this computer, then try again.', 'retry'],
    slow: [`${name} is taking too long`, 'Try again, or choose a faster model in Settings.', 'retry'],
    muddled: ['The AI got confused', 'Try again, or say it in a different way. A stronger model can also help.', 'retry'],
    other: ['That didn\'t work', 'Something unexpected happened with your AI provider. Try again, or switch to another model.', 'retry'],
  }[kind];
  return new Problem(kind, { title: P[0], text: P[1], fix: P[2], raw, status });
}

/** Problems from Chrome or from our own code. */
export function anyProblem(e) {
  if (e instanceof Problem) return e;
  const m = e?.message || String(e);
  if (/already attached|another (tool|debugger)/i.test(m)) return new Problem('attached', { title: 'Another tool is using this tab', text: 'Close Chrome\'s developer tools or other automation extensions on this tab, then try again.', raw: m });
  if (/no tab with|tab was closed|no longer exists|frame.*removed/i.test(m)) return new Problem('tab', { title: 'The tab was closed', text: 'Open the page again, then give me the task.', fix: 'none', raw: m });
  if (/cannot (access|attach|be scripted)|can.t be scripted|extensions gallery|chrome:\/\/|not allowed|doesn't allow control/i.test(m)) return new Problem('page', { title: 'I can\'t work on this page', text: 'Chrome protects some pages, such as its own settings and the Web Store. Open a normal website and try again.', fix: 'none', raw: m });
  return new Problem('unknown', { title: 'Something went wrong', text: 'Try again. If it keeps happening, reload the page and give me the task once more.', raw: `${m}\n${e?.stack || ''}` });
}
/** A step that failed for a technical reason, in a few plain words. */
export function stepProblem(e) {
  const m = e?.message || String(e);
  if (/cannot access|scripted|gallery/i.test(m)) return 'Chrome doesn\'t allow this here';
  if (/detached|not attached|target closed|no tab/i.test(m)) return 'the connection to the page was lost';
  return 'the page didn\'t respond';
}

export function voiceProblem(name, raw, { status = 0, opened = true, local = false } = {}) {
  const t = String(raw || ''), k = kindOf(status, t);
  const V = /accept.{0,12}terms|unaccepted/i.test(t) ? ['Accept the terms first', `Sign in to ${name} and accept the speech-to-text terms, then try again.`, 'none']
    : k === 'key' || k === 'denied' || /auth|unauthor|forbidden|permission/i.test(t) ? ['Your voice key isn\'t working', `${name} didn't accept the key. Check it in Settings.`, 'voice']
    : k === 'credit' || k === 'day' || /quota/i.test(t) ? ['Your voice allowance has run out', `Add credit to your ${name} account, or choose another voice provider.`, 'voice']
    : k === 'busy' ? ['Voice needs a short break', 'You\'ve used it a lot in a short time. Wait a minute, then try again.', 'none']
    : !navigator.onLine ? ['You\'re offline', 'Check your internet connection, then press the microphone again.', 'none']
    : local ? [`${name} isn't running`, 'Start it on this computer, then press the microphone again.', 'none']
    : !opened ? ['Voice couldn\'t start', `Check your ${name} key and language in Settings, then try again.`, 'voice']
    : ['Voice stopped', 'The connection was lost. Press the microphone to start again.', 'none'];
  return new Problem('voice', { title: V[0], text: V[1], fix: V[2], raw: `${name} ${status || ''} ${t}`, status });
}
