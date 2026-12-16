import net from 'node:net';

const [to = 'test@example.com', port = 2525] = process.argv.slice(2);
const code = String(Math.floor(100000 + Math.random() * 900000));
const steps = [
  'EHLO tester.local', 'MAIL FROM:<no-reply@acme.test>', `RCPT TO:<${to}>`, 'DATA',
  ['From: Acme Security <no-reply@acme.test>', `To: <${to}>`, `Subject: Your Acme verification code is ${code}`,
    `Date: ${new Date().toUTCString()}`, `Message-ID: <${Date.now()}@acme.test>`, 'Content-Type: text/html; charset=utf-8', '',
    `<p>Hi,</p><p>Use this one-time code to sign in:</p><h2>${code}</h2><p>It expires in 10 minutes.</p>`, '.'].join('\r\n'),
  'QUIT'
];
const socket = net.connect(Number(port), '127.0.0.1');
let buffer = '';
socket.on('data', d => {
  buffer += d;
  const lines = buffer.split('\r\n');
  buffer = lines.pop();
  for (const line of lines) {
    console.log(line);
    if (/^[45]\d\d /.test(line)) socket.end();
    else if (/^\d{3} /.test(line) && steps.length) socket.write(steps.shift() + '\r\n');
  }
});
socket.on('close', () => console.log(steps.length ? 'failed' : `sent code ${code} to ${to}`));
