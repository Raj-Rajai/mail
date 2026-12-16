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

## Add your own email address

1. Click **Domains** (bottom of the sidebar), add `yourdomain.com`.
2. Click **+** next to *Addresses*, type a name (`otp`, `signup`, or **Random**), pick the domain, **Create**. The address is copied to your clipboard.
3. Use that address on any site. Mail arrives live in the inbox, and the OTP shows with a Copy button.

Catch-all on (default): any `anything@yourdomain.com` is accepted, saved addresses are just shortcuts. Catch-all off: only addresses you created are accepted, everything else is rejected.

The domain still needs its mail routed here (MX record or Cloudflare, below), otherwise nothing arrives.

## Deploy on Render

Render only lets HTTP/HTTPS in, so it cannot receive SMTP on port 25. Cloudflare Email Routing (free) receives the mail and forwards it to the app's `/inbound` webhook over HTTPS.

1. Push this folder to a GitHub repo.
2. Render dashboard → **New** → **Blueprint** → pick the repo. It reads `render.yaml` (Docker, Starter plan, 1 GB disk on `/data`).
3. Fill `ADMIN_PASSWORD` and `MAIL_DOMAINS` (e.g. `yourdomain.com`) when asked. `SESSION_SECRET` and `INBOUND_SECRET` are generated.
4. After deploy, open `https://<your-service>.onrender.com`, sign in. Copy `INBOUND_SECRET` from the service's **Environment** tab.
5. Cloudflare (your domain must use Cloudflare DNS):
   1. **Workers & Pages** → **Create** → **Worker** → name it `mail-forward` → **Edit code** → paste `cloudflare/email-worker.js` → **Deploy**.
   2. Worker → **Settings** → **Variables and Secrets**: add `INBOX_URL` = `https://<your-service>.onrender.com/inbound` and secret `INBOUND_SECRET` = the value from Render.
   3. Domain → **Email** → **Email Routing** → **Enable** (it adds the MX and SPF records for you).
   4. **Routing rules** → **Catch-all address** → action **Send to a Worker** → `mail-forward` → enable.
6. Send a mail from Gmail to `test@yourdomain.com`. It shows up in the UI within seconds.

Notes:
- The free Render plan has no disk (mail is lost on every restart) and sleeps after 15 minutes idle, so the first mail after a sleep can time out. Use Starter for OTPs you rely on.
- Test the webhook by hand:

  ```bash
  curl -X POST https://<your-service>.onrender.com/inbound \
    -H "authorization: Bearer <INBOUND_SECRET>" -H "content-type: message/rfc822" \
    -H "x-envelope-to: test@yourdomain.com" --data-binary $'Subject: code 123456\r\n\r\nYour code is 123456'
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
| `MAIL_DOMAINS` | any | domains added on first start, more can be added in the UI |
| `SPAM_THRESHOLD` | 5 | score at which mail goes to Spam |
| `RETENTION_DAYS` | 7 | auto-delete older mail, `0` keeps forever |
| `MAX_SIZE_MB` | 10 | max message size |
| `INBOUND_SECRET` | none | enables `POST /inbound` webhook |
| `SMTP_ENABLED` | true | `false` on hosts without SMTP ports (Render) |

Marking a message as spam blocks that sender; "Not spam" allows them.

Keyboard: `/` search, `j`/`k` next/previous, `c` copy code, `Esc` close.
