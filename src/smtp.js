import fs from 'node:fs';
import { SMTPServer } from 'smtp-server';
import cfg from './config.js';
import { accepts, store } from './ingest.js';

const fail = (code, message) => Object.assign(new Error(message), { responseCode: code });
const tls = cfg.tlsKey && cfg.tlsCert ? { key: fs.readFileSync(cfg.tlsKey), cert: fs.readFileSync(cfg.tlsCert) } : {};

export function startSmtp() {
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
      cb(accepts(address) ? undefined : fail(550, '5.1.1 Mailbox unavailable'));
    },
    onData(stream, session, cb) {
      const chunks = [];
      stream.on('data', c => chunks.push(c));
      stream.on('end', () => {
        if (stream.sizeExceeded) return cb(fail(552, '5.3.4 Message too large'));
        store(Buffer.concat(chunks), session).then(
          id => cb(null, `Stored as ${id}`),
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
