import crypto from 'node:crypto';
import cfg from './config.js';
import * as db from './db.js';
import { startSmtp } from './smtp.js';
import { startWeb } from './server.js';

if (!cfg.password) {
  cfg.password = crypto.randomBytes(9).toString('base64url');
  console.warn(`ADMIN_PASSWORD not set, using generated password: ${cfg.password}`);
}
if (!db.domainCount()) console.warn('No domains configured, accepting mail for any domain');
if (!cfg.inboundSecret) console.warn('INBOUND_SECRET not set, /inbound webhook disabled');

if (cfg.smtp) startSmtp();
await startWeb();
console.log(`mailbox ui on http://localhost:${cfg.webPort}`);

if (cfg.retentionDays > 0) {
  const sweep = () => db.purge(cfg.retentionDays);
  sweep();
  setInterval(sweep, 36e5).unref();
}
