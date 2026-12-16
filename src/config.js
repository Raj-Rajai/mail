import crypto from 'node:crypto';

const e = process.env;
const list = v => (v || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

export default {
  domains: list(e.MAIL_DOMAINS),
  hostname: e.SMTP_HOSTNAME || 'localhost',
  smtpPorts: list(e.SMTP_PORTS ?? '2525,2587').map(Number),
  smtpsPorts: list(e.SMTPS_PORTS ?? '2465').map(Number),
  smtp: e.SMTP_ENABLED !== 'false',
  webPort: Number(e.PORT || e.WEB_PORT || 8080),
  inboundSecret: e.INBOUND_SECRET || '',
  dataDir: e.DATA_DIR || './data',
  password: e.ADMIN_PASSWORD || '',
  secret: e.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  spamThreshold: Number(e.SPAM_THRESHOLD || 5),
  retentionDays: Number(e.RETENTION_DAYS ?? 7),
  maxSize: Number(e.MAX_SIZE_MB || 10) * 1048576,
  tlsKey: e.TLS_KEY_FILE,
  tlsCert: e.TLS_CERT_FILE,
  secureCookie: e.COOKIE_SECURE === 'true',
  trustProxy: e.TRUST_PROXY === 'true'
};
