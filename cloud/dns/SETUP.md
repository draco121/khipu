# `vigill.dev` & `work.vigill.dev` DNS & Resend Email Setup

All email (personal `@vigill.dev` webmail Inbox & Outbox, transactional auth/billing/device notifications, and inbound receiving), Admin Portal, and UX Analytics run on the dedicated **`vigill-work`** Worker (`https://work.vigill.dev`, configured via `cloud/wrangler.work.toml`), completely isolated from the main customer Worker (`khipu-cloud` on `https://vigill.dev`).

## 1. Resend Outbound Domain Setup (`vigill.dev`)

1. In **Resend Dashboard → Domains → Add Domain**, enter `vigill.dev`.
2. Add Resend's DNS records (`resend._domainkey` TXT, `send` SPF TXT, and `send` MX) in Cloudflare DNS as **DNS only (gray cloud)**.
3. Add a DMARC record (gray cloud):
   - Type: `TXT` | Name: `_dmarc` | Content: `v=DMARC1; p=none;`
4. Configure the Resend API key (**Full Access** so both outbound sending and the Resend Receiving API work) on **`vigill-work`**:
   ```bash
   cd cloud
   wrangler -c wrangler.work.toml secret put RESEND_API_KEY
   ```

## 2. Resend Inbound Receiving (`*@vigill.dev` → Native D1 Inbox on `work.vigill.dev`)

1. In **Resend Dashboard → Domains → `vigill.dev`**, enable **Receiving** and add Resend's inbound `MX` record on `@` in Cloudflare DNS (**DNS only / gray cloud**).
2. In **Resend Dashboard → Webhooks → Add Webhook**:
   - **Endpoint URL:** `https://vigill.dev/api/v1/webhooks/resend` (or `https://work.vigill.dev/api/v1/webhooks/resend` — both route directly at the edge to `vigill-work`)
   - **Events:** `email.received`, `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.opened`, `email.clicked`
3. Copy the signing secret (`whsec_...`) and set it on **`vigill-work`**:
   ```bash
   cd cloud
   wrangler -c wrangler.work.toml secret put RESEND_WEBHOOK_SECRET
   ```

> Inbound emails to `hello@vigill.dev`, `support@vigill.dev`, or any `*@vigill.dev` address are stored directly in D1 (`mailbox_messages`) with zero external email forwarding. Read, search, and send threaded `@vigill.dev` replies directly from **`https://work.vigill.dev/mail`**.

## 3. Verify

```bash
curl -sS https://vigill.dev/api/health
curl -sS https://work.vigill.dev/api/health
dig +short MX vigill.dev
dig +short TXT _dmarc.vigill.dev
```
