# OTP Mailbox

Receive-only mail server with a web mailbox. Catch-all for your domains: any `whatever@yourdomain.com` lands in the inbox. OTP codes are detected and shown with a copy button. Spam is scored and filed into a Spam folder.

Stack: Node 24, Fastify, `smtp-server` + `mailparser`, SQLite (`node:sqlite`).

## Run locally

```powershell
npm install
npm start
```

UI: http://localhost:8080 (password is printed in the console unless `ADMIN_PASSWORD` is set).

Send a test OTP mail:

```powershell
npm run test:send -- test@example.com 2525
```

## Deploy (VPS with Docker)

1. Copy `.env.example` to `.env` and set `MAIL_DOMAINS`, `SMTP_HOSTNAME`, `ADMIN_PASSWORD`, `SESSION_SECRET`.
2. DNS for each domain:

   | Type | Name | Value |
   |------|------|-------|
   | A | `mail.example.com` | server IP |
   | MX | `example.com` | `mail.example.com` (priority 10) |
   | TXT | `example.com` | `v=spf1 -all` (this server never sends) |

   Set the reverse DNS (PTR) of the server IP to `mail.example.com` in your VPS panel.
3. Open the ports on the server firewall and in the cloud provider's security group:

   ```bash
   sudo ufw allow 25,465,587/tcp
   sudo ufw allow 80,443/tcp
   ```

   Port 25 is the one other mail servers deliver to. 465/587 are also open but accept mail only for your domains (no relay, no AUTH).
4. Start it:

   ```bash
   docker compose up -d --build
   ```

   With HTTPS for the UI (set `WEB_DOMAIN`, `WEB_BIND=127.0.0.1`, `COOKIE_SECURE=true`, `TRUST_PROXY=true` in `.env`):

   ```bash
   docker compose --profile https up -d --build
   ```

5. Optional STARTTLS cert for SMTP: put `key.pem` / `cert.pem` in `./certs` and set `TLS_KEY_FILE=/certs/key.pem`, `TLS_CERT_FILE=/certs/cert.pem`. Without it a self-signed cert is used, which senders accept for opportunistic TLS.

Check delivery from outside: `nc mail.example.com 25` should show the `220` banner.

## Settings

| Variable | Default | |
|---|---|---|
| `MAIL_DOMAINS` | any | comma-separated domains to accept |
| `SPAM_THRESHOLD` | 5 | score at which mail goes to Spam |
| `RETENTION_DAYS` | 7 | auto-delete older mail, `0` keeps forever |
| `MAX_SIZE_MB` | 10 | max message size |

Marking a message as spam blocks that sender; "Not spam" allows them.

Keyboard: `/` search, `j`/`k` next/previous, `c` copy code, `Esc` close.
