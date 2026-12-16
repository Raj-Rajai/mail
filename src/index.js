import crypto from 'node:crypto';
import cfg from './config.js';
import * as db from './db.js';
import { startSmtp } from './smtp.js';
import { startWeb, broadcast } from './server.js';

if (!cfg.password) {
  cfg.password = crypto.randomBytes(9).toString('base64url');
  console.warn(`ADMIN_PASSWORD not set, using generated password: ${cfg.password}`);
}
if (!cfg.domains.length) console.warn('MAIL_DOMAINS not set, accepting mail for any domain');

startSmtp(m => broadcast({ id: m.id, from: m.from_name || m.from_addr, subject: m.subject, otp: m.otp, spam: m.spam, rcpt: m.rcpt }));
await startWeb();
console.log(`mailbox ui on http://localhost:${cfg.webPort}`);

if (cfg.retentionDays > 0) {
  const sweep = () => db.purge(cfg.retentionDays);
  sweep();
  setInterval(sweep, 36e5).unref();
}
