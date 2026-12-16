import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import serveStatic from '@fastify/static';
import cfg from './config.js';
import * as db from './db.js';
import { accepts, events, store } from './ingest.js';

const pub = path.join(import.meta.dirname, '..', 'public');
const app = Fastify({ trustProxy: cfg.trustProxy });
const clients = new Set();
const attempts = new Map();
const hash = s => crypto.createHash('sha256').update(s).digest();
const same = (a, b) => crypto.timingSafeEqual(hash(String(a ?? '')), hash(b));
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const LOCAL = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/;
const sign = exp => crypto.createHmac('sha256', cfg.secret).update(String(exp)).digest('base64url');
const valid = (token = '') => {
  const [exp, sig = ''] = token.split('.');
  return Number(exp) > Date.now() && sig.length === 43 && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(exp)));
};
const headers = {
  'content-security-policy': "default-src 'self'; img-src * data:; style-src 'self' 'unsafe-inline'; font-src * data:; frame-ancestors 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer'
};

app.register(cookie);
app.register(serveStatic, { root: pub });
app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => done(null, Object.fromEntries(new URLSearchParams(body))));
app.addContentTypeParser(['message/rfc822', 'application/octet-stream'], { parseAs: 'buffer', bodyLimit: cfg.maxSize }, (req, body, done) => done(null, body));

app.addHook('onRequest', async (req, reply) => {
  reply.headers(headers);
  if (req.url.startsWith('/api/') && !valid(req.cookies.sid)) return reply.code(401).send({ error: 'unauthorized' });
});

app.get('/login', (req, reply) => reply.type('text/html').send(
  fs.readFileSync(path.join(pub, 'login.html'), 'utf8').replace('<!--error-->', req.query.e ? '<p class="error">Wrong password</p>' : '')
));

app.post('/login', (req, reply) => {
  const now = Date.now();
  const tries = attempts.get(req.ip);
  if (tries?.reset > now && tries.n >= 10) return reply.code(429).send('Too many attempts, try again later');
  if (!same(req.body?.password, cfg.password)) {
    attempts.set(req.ip, tries?.reset > now ? { ...tries, n: tries.n + 1 } : { n: 1, reset: now + 9e5 });
    return reply.redirect('/login?e=1');
  }
  attempts.delete(req.ip);
  const exp = now + 7 * 864e5;
  reply.setCookie('sid', `${exp}.${sign(exp)}`, { path: '/', httpOnly: true, sameSite: 'strict', secure: cfg.secureCookie, expires: new Date(exp) }).redirect('/');
});

app.get('/logout', (req, reply) => reply.clearCookie('sid', { path: '/' }).redirect('/login'));

app.post('/inbound', async (req, reply) => {
  if (!cfg.inboundSecret || !same(req.headers.authorization, `Bearer ${cfg.inboundSecret}`)) return reply.code(401).send({ error: 'unauthorized' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return reply.code(400).send({ error: 'send the raw message as message/rfc822' });
  const rcpt = String(req.headers['x-envelope-to'] || '').split(',').map(a => a.trim().toLowerCase()).filter(a => a.includes('@') && accepts(a));
  if (!rcpt.length) return reply.code(403).send({ error: 'recipient not accepted' });
  const id = await store(req.body, {
    envelope: { mailFrom: { address: String(req.headers['x-envelope-from'] || '') }, rcptTo: rcpt.map(address => ({ address })) },
    remoteAddress: req.ip,
    clientHostname: 'inbound-webhook'
  });
  return { id };
});

app.get('/api/meta', async () => ({ hostname: cfg.hostname, domains: db.domains(), counts: db.counts(), addresses: db.addresses() }));

app.post('/api/domains', async (req, reply) => {
  const name = String(req.body?.name || '').trim().toLowerCase();
  if (!DOMAIN.test(name)) return reply.code(400).send({ error: 'Enter a valid domain like example.com' });
  db.addDomain(name);
  return { name };
});

app.patch('/api/domains/:name', async req => ({ ok: db.setCatchAll(req.params.name, req.body?.catch_all) > 0 }));
app.delete('/api/domains/:name', async req => ({ ok: db.removeDomain(req.params.name) > 0 }));

app.post('/api/mailboxes', async (req, reply) => {
  const address = String(req.body?.address || '').trim().toLowerCase();
  const [local, name] = address.split('@');
  if (!LOCAL.test(local || '') || !db.domain(name)) return reply.code(400).send({ error: 'Use letters, numbers, dots or dashes on one of your domains' });
  db.addMailbox(address);
  return { address };
});

app.delete('/api/mailboxes/:address', async req => ({ ok: db.removeMailbox(req.params.address.toLowerCase()) > 0 }));

app.get('/api/messages', async req => ({
  messages: db.list(req.query).map(m => ({ ...m, preview: (m.preview || '').replace(/\s+/g, ' ').trim() }))
}));

app.get('/api/messages/:id', async (req, reply) => {
  const m = db.get(Number(req.params.id));
  if (!m) return reply.code(404).send({ error: 'not found' });
  if (!m.read) db.markRead(m.id);
  return { ...m, attachments: JSON.parse(m.attachments || '[]'), spam_reasons: JSON.parse(m.spam_reasons || '[]') };
});

app.get('/api/messages/:id/raw', async (req, reply) => {
  const raw = db.raw(Number(req.params.id));
  return raw ? reply.type('text/plain; charset=utf-8').send(Buffer.from(raw)) : reply.code(404).send({ error: 'not found' });
});

app.post('/api/messages/:id/spam', async (req, reply) => {
  const m = db.get(Number(req.params.id));
  if (!m) return reply.code(404).send({ error: 'not found' });
  const spam = Boolean(req.body?.spam);
  db.setSpam(m.id, spam);
  if (m.from_addr) db.setRule(m.from_addr, spam ? 'block' : 'allow');
  return { ok: true };
});

app.delete('/api/messages/:id', async req => ({ deleted: db.remove(Number(req.params.id)) }));
app.delete('/api/spam', async () => ({ deleted: db.emptySpam() }));

app.get('/api/events', (req, reply) => {
  reply.hijack();
  reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  reply.raw.write(': connected\n\n');
  clients.add(reply.raw);
  req.raw.on('close', () => clients.delete(reply.raw));
});

setInterval(() => clients.forEach(c => c.write(': ping\n\n')), 25000).unref();

events.on('mail', data => clients.forEach(c => c.write(`event: mail\ndata: ${JSON.stringify(data)}\n\n`)));

export const startWeb = () => app.listen({ port: cfg.webPort, host: '0.0.0.0' });
