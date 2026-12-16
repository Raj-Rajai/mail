import fs from 'node:fs';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import cfg from './config.js';
import * as db from './db.js';
import { findOtp, scoreSpam } from './analyze.js';

const fail = (code, message) => Object.assign(new Error(message), { responseCode: code });
const tls = cfg.tlsKey && cfg.tlsCert ? { key: fs.readFileSync(cfg.tlsKey), cert: fs.readFileSync(cfg.tlsCert) } : {};

async function store(raw, session) {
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
  return { ...msg, id: db.insert(msg) };
}

export function startSmtp(onMail) {
  const options = secure => ({
    ...tls,
    secure,
    name: cfg.hostname,
    banner: 'receive-only',
    authOptional: true,
    disabledCommands: ['AUTH'],
    size: cfg.maxSize,
    logger: false,
    onRcptTo({ address }, session, cb) {
      const domain = address.split('@')[1]?.toLowerCase();
      cb(cfg.domains.length && !cfg.domains.includes(domain) ? fail(550, '5.7.1 Relaying denied') : undefined);
    },
    onData(stream, session, cb) {
      const chunks = [];
      stream.on('data', c => chunks.push(c));
      stream.on('end', () => {
        if (stream.sizeExceeded) return cb(fail(552, '5.3.4 Message too large'));
        store(Buffer.concat(chunks), session).then(
          m => (onMail(m), cb(null, `Stored as ${m.id}`)),
          e => (console.error(e), cb(fail(451, '4.3.0 Temporary failure')))
        );
      });
    }
  });
  for (const [port, secure] of [...cfg.smtpPorts.map(p => [p, false]), ...cfg.smtpsPorts.map(p => [p, true])]) {
    const server = new SMTPServer(options(secure));
    server.on('error', e => console.error(`smtp ${port}:`, e.message));
    server.listen(port, () => console.log(`smtp listening on ${port}${secure ? ' (tls)' : ''}`));
  }
}
