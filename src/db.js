import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import cfg from './config.js';

fs.mkdirSync(cfg.dataDir, { recursive: true });
const db = new DatabaseSync(path.join(cfg.dataDir, 'mail.db'));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  received_at INTEGER NOT NULL,
  mail_from TEXT,
  rcpt TEXT NOT NULL,
  from_name TEXT,
  from_addr TEXT,
  subject TEXT,
  text TEXT,
  html TEXT,
  otp TEXT,
  attachments TEXT,
  spam INTEGER NOT NULL DEFAULT 0,
  spam_score REAL,
  spam_reasons TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  size INTEGER,
  remote TEXT,
  raw BLOB
);
CREATE INDEX IF NOT EXISTS messages_spam ON messages (spam, id);
CREATE TABLE IF NOT EXISTS sender_rules (address TEXT PRIMARY KEY, verdict TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS domains (name TEXT PRIMARY KEY, catch_all INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mailboxes (address TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
`);

const cache = new Map();
const q = sql => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
const folders = { inbox: 'spam = 0', spam: 'spam = 1', all: '1' };
const fields = 'received_at, mail_from, rcpt, from_name, from_addr, subject, text, html, otp, attachments, spam, spam_score, spam_reasons, size, remote';

export const insert = m => Number(q(`INSERT INTO messages (${fields}, raw) VALUES (${`${fields}, raw`.split(', ').map(f => '$' + f)})`).run(m).lastInsertRowid);

export function list({ folder, search, to, limit }) {
  const where = [folders[folder] || folders.inbox];
  const args = [];
  if (to) where.push("instr(' ' || rcpt || ' ', ?) > 0"), args.push(` ${to.toLowerCase()} `);
  if (search) where.push('(subject LIKE ? OR from_addr LIKE ? OR from_name LIKE ? OR rcpt LIKE ? OR text LIKE ?)'), args.push(...Array(5).fill(`%${search}%`));
  return q(`SELECT id, received_at, from_name, from_addr, rcpt, subject, substr(text, 1, 200) AS preview, otp, spam, read FROM messages WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`)
    .all(...args, Math.min(Number(limit) || 200, 500));
}

export const get = id => q(`SELECT id, read, ${fields} FROM messages WHERE id = ?`).get(id);
export const raw = id => q('SELECT raw FROM messages WHERE id = ?').get(id)?.raw;
export const markRead = id => q('UPDATE messages SET read = 1 WHERE id = ?').run(id);
export const setSpam = (id, spam) => q('UPDATE messages SET spam = ? WHERE id = ?').run(spam ? 1 : 0, id);
export const remove = id => q('DELETE FROM messages WHERE id = ?').run(id).changes;
export const emptySpam = () => q('DELETE FROM messages WHERE spam = 1').run().changes;
export const purge = days => q('DELETE FROM messages WHERE received_at < ?').run(Date.now() - days * 864e5).changes;
export const counts = () => q('SELECT COUNT(*) AS "all", COALESCE(SUM(spam = 0 AND read = 0), 0) AS unread, COALESCE(SUM(spam = 1), 0) AS spam FROM messages').get();
export const rule = address => q('SELECT verdict FROM sender_rules WHERE address = ?').get(address)?.verdict;
export const setRule = (address, verdict) => q('INSERT INTO sender_rules (address, verdict) VALUES (?, ?) ON CONFLICT (address) DO UPDATE SET verdict = excluded.verdict').run(address, verdict);

export const domains = () => q('SELECT name, catch_all FROM domains ORDER BY name').all();
export const domain = name => q('SELECT name, catch_all FROM domains WHERE name = ?').get(name);
export const domainCount = () => q('SELECT COUNT(*) AS n FROM domains').get().n;
export const addDomain = name => q('INSERT OR IGNORE INTO domains (name, created_at) VALUES (?, ?)').run(name, Date.now());
export const setCatchAll = (name, on) => q('UPDATE domains SET catch_all = ? WHERE name = ?').run(on ? 1 : 0, name).changes;
export const removeDomain = name => (q('DELETE FROM mailboxes WHERE address LIKE ?').run(`%@${name}`), q('DELETE FROM domains WHERE name = ?').run(name).changes);
export const mailboxes = () => q('SELECT address FROM mailboxes ORDER BY address').all().map(r => r.address);
export const hasMailbox = address => Boolean(q('SELECT 1 FROM mailboxes WHERE address = ?').get(address));
export const addMailbox = address => q('INSERT OR IGNORE INTO mailboxes (address, created_at) VALUES (?, ?)').run(address, Date.now());
export const removeMailbox = address => q('DELETE FROM mailboxes WHERE address = ?').run(address).changes;

export function addresses() {
  const saved = new Set(mailboxes());
  const tally = Object.fromEntries([...saved].map(a => [a, 0]));
  for (const { rcpt } of q('SELECT rcpt FROM messages WHERE spam = 0 ORDER BY id DESC LIMIT 5000').all())
    for (const a of rcpt.split(' ')) tally[a] = (tally[a] || 0) + 1;
  return Object.entries(tally).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 100).map(([address, count]) => ({ address, count, saved: saved.has(address) }));
}

cfg.domains.forEach(addDomain);
