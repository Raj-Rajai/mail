import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import serveStatic from '@fastify/static';
import cfg from './config.js';
import * as db from './db.js';

const pub = path.join(import.meta.dirname, '..', 'public');
const app = Fastify({ trustProxy: cfg.trustProxy });
const clients = new Set();
const attempts = new Map();
const hash = s => crypto.createHash('sha256').update(s).digest();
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
  if (!crypto.timingSafeEqual(hash(String(req.body?.password ?? '')), hash(cfg.password))) {
    attempts.set(req.ip, tries?.reset > now ? { ...tries, n: tries.n + 1 } : { n: 1, reset: now + 9e5 });
    return reply.redirect('/login?e=1');
  }
  attempts.delete(req.ip);
  const exp = now + 7 * 864e5;
  reply.setCookie('sid', `${exp}.${sign(exp)}`, { path: '/', httpOnly: true, sameSite: 'strict', secure: cfg.secureCookie, expires: new Date(exp) }).redirect('/');
});

app.get('/logout', (req, reply) => reply.clearCookie('sid', { path: '/' }).redirect('/login'));

app.get('/api/meta', async () => ({ domains: cfg.domains, hostname: cfg.hostname, counts: db.counts(), addresses: db.addresses() }));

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

export const broadcast = data => clients.forEach(c => c.write(`event: mail\ndata: ${JSON.stringify(data)}\n\n`));
export const startWeb = () => app.listen({ port: cfg.webPort, host: '0.0.0.0' });
