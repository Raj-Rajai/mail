import cfg from './config.js';

const KEY = /code|otp|one[-\s]?time|verif|passcode|password|\bpin\b|token|log ?in|sign[-\s]?in|2fa|mfa|security|authenticat|confirm/gi;
const CAND = /(?<![\w-])(?:[A-Z]{1,3}-)?(?:\d{3}[ -]\d{3}|\d{4,8}|(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8})(?![\w-])/g;
const PRIVATE = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80:)/i;
const PHRASES = {
  viagra: 3, cialis: 3, casino: 2, lottery: 3, jackpot: 2, 'you have won': 3, 'claim your prize': 3,
  'crypto giveaway': 3, 'investment opportunity': 2, '100% free': 2, 'risk-free': 1.5, 'act now': 1.5,
  'limited time offer': 1.5, 'click here': 1, inheritance: 2, 'wire transfer': 1.5, 'dear friend': 2,
  'weight loss': 2, 'hot singles': 3
};

export function findOtp(subject = '', text = '') {
  const hay = `${subject}\n${text}`.slice(0, 6000);
  const keys = [...hay.matchAll(KEY)].map(m => m.index);
  let best = null;
  for (const { 0: v, index: i } of keys.length ? hay.matchAll(CAND) : []) {
    if (/^(19|20)\d\d$/.test(v) || !keys.some(k => (i >= k && i - k < 120) || (k >= i && k - i < 60))) continue;
    const score = (/^[\d -]+$/.test(v) ? 2 : 1) + (i < subject.length ? 1 : 0);
    if (!best || score > best.score) best = { score, v };
  }
  return best ? best.v.replace(/^(\d{3})[ -](\d{3})$/, '$1$2') : null;
}

export function scoreSpam({ parsed, text, html, session, otp, rule }) {
  if (rule) return { spam: rule === 'block', score: rule === 'block' ? 99 : -99, reasons: [`sender ${rule}ed by you`] };
  const reasons = [];
  let score = 0;
  const add = (n, reason) => { score += n; reasons.push(`${n > 0 ? '+' : ''}${n} ${reason}`); };
  const subject = parsed.subject?.trim() || '';
  const host = session.clientHostname || '';
  if (/^yes/i.test(parsed.headers.get('x-spam-flag') || '')) add(5, 'upstream spam flag');
  if (!subject) add(1.5, 'no subject');
  else if (subject.length > 8 && /[A-Z]/.test(subject) && subject === subject.toUpperCase()) add(1.5, 'all-caps subject');
  if (/!{2,}/.test(subject)) add(1, 'repeated exclamation marks');
  if (!parsed.from?.value?.[0]?.address) add(2, 'missing From');
  if (!parsed.messageId) add(1, 'missing Message-ID');
  if (!parsed.headers.has('date')) add(0.5, 'missing Date');
  if ((!host || host.startsWith('[')) && !PRIVATE.test(session.remoteAddress || '')) add(2, 'sender has no reverse DNS');
  if (((html || text).match(/https?:\/\//gi) || []).length > 25) add(1.5, 'too many links');
  const body = `${subject} ${text}`.toLowerCase();
  const hits = Object.entries(PHRASES).reduce((s, [p, w]) => s + (body.includes(p) ? w : 0), 0);
  if (hits) add(Math.min(hits, 6), 'spammy phrases');
  if (otp) add(-2, 'contains a verification code');
  return { spam: score >= cfg.spamThreshold, score, reasons };
}
