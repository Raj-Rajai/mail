import { EventEmitter } from 'node:events';
import { simpleParser } from 'mailparser';
import * as db from './db.js';
import { findOtp, scoreSpam } from './analyze.js';

export const events = new EventEmitter();

export function accepts(address) {
  const [local, name] = address.toLowerCase().split('@');
  const domain = db.domain(name);
  if (!domain) return db.domainCount() === 0;
  return Boolean(domain.catch_all) || db.hasMailbox(`${local}@${name}`);
}

export async function store(raw, session) {
  const parsed = await simpleParser(raw, { skipImageLinks: true, skipTextToHtml: true });
  const from = parsed.from?.value?.[0] || {};
  const fromAddr = (from.address || '').toLowerCase();
  const text = (parsed.text || '').trim();
  const html = parsed.html || '';
  const otp = findOtp(parsed.subject, text);
  const verdict = scoreSpam({ parsed, text, html, session, otp, rule: db.rule(fromAddr) });
  const msg = {
    received_at: Date.now(),
    mail_from: session.envelope.mailFrom?.address || '',
    rcpt: session.envelope.rcptTo.map(r => r.address.toLowerCase()).join(' '),
    from_name: from.name || '',
    from_addr: fromAddr,
    subject: parsed.subject || '',
    text,
    html,
    otp,
    attachments: JSON.stringify(parsed.attachments.map(a => ({ name: a.filename || 'attachment', type: a.contentType, size: a.size }))),
    spam: verdict.spam ? 1 : 0,
    spam_score: verdict.score,
    spam_reasons: JSON.stringify(verdict.reasons),
    size: raw.length,
    remote: `${session.remoteAddress} ${session.clientHostname || ''}`.trim(),
    raw
  };
  const id = db.insert(msg);
  events.emit('mail', { id, from: msg.from_name || fromAddr, subject: msg.subject, otp, spam: msg.spam, rcpt: msg.rcpt });
  return id;
}
