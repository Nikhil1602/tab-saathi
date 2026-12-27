// Safety rules that run in code, whatever the AI model says.

const ACTS =
  'send|submit|post|publish|tweet|pay|payments?|buy|purchase|order now|place (?:your |my )?order|check ?out|book|reserve|' +
  'delete|remove|trash|discard|erase|clear all|unsubscribe|subscribe|confirm|approve|accept|agree|authori[sz]e|' +
  'allow|grant|transfer|withdraw|donate|share|invite|sign up|register|create account|install|log ?out|sign ?out|' +
  'deactivate|archive|merge|deploy|call|place bid|apply now|' +
  'cancel (?:my |your |the )?(?:order|subscription|booking|plan|membership|account)|close account';
// What still needs a yes with full access, when "ask before paying or deleting" is on.
const GRAVE = /(?:^|[^a-z])(?:pay|payments?|buy|purchase|order now|place (?:your |my )?order|check ?out|transfer|withdraw|donate|delete|remove|erase|clear all|empty (?:trash|bin)|close account|deactivate|cancel (?:my |your |the )?(?:order|subscription|booking|plan|membership|account))(?:[^a-z]|$)|भुगतान|खरीद|हटा|डिलीट|eliminar|pagar|comprar|supprimer|payer|acheter|löschen|bezahlen|kaufen/i;
export const isGrave = (text) => GRAVE.test(text || '');
const ANYWHERE = new RegExp(`(?:^|[^a-z])(?:${ACTS})(?:[^a-z]|$)`, 'i');
const AT_START = new RegExp(`^[^a-z]*(?:${ACTS})(?:[^a-z]|$)`, 'i');
const OTHER_LANGUAGES = /भेज|हटा|डिलीट|भुगतान|खरीद|ऑर्डर|जमा कर|enviar|eliminar|pagar|comprar|supprimer|envoyer|payer|acheter|löschen|senden|bezahlen|kaufen/i;

/**
 * Why this step needs the user's yes, or null when it can go ahead.
 * d: what the element is right now (from page.js). ctx: { typedHere, modelSaysRisky, viaKey }.
 */
export function riskReason(d, ctx = {}) {
  if (ctx.full) {
    if (!ctx.careful || d.editable || (d.tag === 'a' && d.isLink && (d.label || '').split(/\s+/).length > 4)) return null;
    return isGrave(d.label) ? `"${d.label.slice(0, 80)}" looks like paying or deleting.` : null;
  }
  if (ctx.modelSaysRisky) return 'The agent marked this step as one that has consequences.';
  const label = (d.label || '').trim();
  const plainLink = d.tag === 'a' && d.isLink;
  if (plainLink) {
    if (label.split(/\s+/).length <= 4 && (AT_START.test(label) || OTHER_LANGUAGES.test(label)))
      return `The link says "${label}".`;
    return null;
  }
  if (ctx.viaKey && d.editable) {
    if (d.search) return null;
    return 'Pressing Enter here may send or submit what was typed.';
  }
  if (d.editable || d.tag === 'select') return null;
  if (d.search) return null;
  if (ANYWHERE.test(label) || OTHER_LANGUAGES.test(label)) return `The button says "${label.slice(0, 80)}".`;
  if (d.submit && d.formHasData) return 'This submits a form.';
  if (!label && ctx.typedHere) return 'This button has no label, and text was typed on this page.';
  return null;
}

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'gen', 'firm', 'ind', 'nic', 'res']);
const SHARED_HOSTS = ['github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'web.app',
  'firebaseapp.com', 'herokuapp.com', 'blogspot.com', 'wordpress.com', 'myshopify.com', 'azurewebsites.net',
  'cloudfront.net', 'amazonaws.com', 'onrender.com', 'glitch.me', 'ngrok.io', 'ngrok-free.app', 'wixsite.com'];

/** The site a URL belongs to: "mail.example.co.in" -> "example.co.in". Null if not a normal web page. */
export function siteOf(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (host.includes(':') || /^[\d.]+$/.test(host) || !host.includes('.')) return u.host;
  const parts = host.split('.');
  for (const s of SHARED_HOSTS) {
    if (host === s) return s;
    if (host.endsWith('.' + s)) return parts.slice(-(s.split('.').length + 1)).join('.');
  }
  const n = parts.at(-1).length === 2 && SECOND_LEVEL.has(parts.at(-2)) ? 3 : 2;
  return parts.slice(-n).join('.');
}

/** True when the user wrote the site's address or its name in their own message. */
export function userNamedSite(site, text) {
  if (!site) return false;
  const t = (text || '').toLowerCase();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`(^|[^a-z0-9.-])((www|[a-z0-9-]+)\\.)*${esc(site)}($|[^a-z0-9.-]|\\.($|\\s))`).test(t)) return true;
  // A bare name ("open wikipedia") counts only for the usual endings, so "gmail" can't approve gmail.evil.example.
  const [name, ...rest] = site.split('.');
  if (!['com', 'org', 'in', 'co.in', 'net', 'io', 'ai', 'gov.in'].includes(rest.join('.')) || name.length < 4) return false;
  return new RegExp(`(^|[^a-z0-9.-])${esc(name)}($|[^a-z0-9.-]|\\.($|\\s))`).test(t);
}
