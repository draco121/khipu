# `vigill.dev` DNS & Resend Email Setup

All email (outbound transactional and inbound receiving) for `vigill.dev` is handled exclusively by **Resend**.

## 1. Clean Up Legacy Mail Records in Cloudflare DNS

In **Cloudflare Dashboard → `vigill.dev` → DNS → Records**, remove all old mail records from previous providers before adding Resend's records:

- Delete all existing `MX` records on `@`
- Delete all existing `SPF` (`v=spf1 ...`) TXT records
- Delete all existing `DKIM` (`*._domainkey`), `_dmarc`, and third-party mail verification TXT/CNAME records
- **Keep:** your `google-site-verification` TXT record (if used) and the Cloudflare Workers custom domain records for `vigill.dev` and `www.vigill.dev`

## 2. Resend Outbound Domain Setup (`vigill.dev`)

1. In **Resend Dashboard → Domains → Add Domain**, enter `vigill.dev`.
2. Use Resend's **Cloudflare Auto-Config**, or add the DNS records Resend shows (`resend._domainkey` TXT, `send` SPF TXT, and `send` MX) in Cloudflare DNS as **DNS only (gray cloud)**.
3. Add a clean DMARC record (gray cloud):
   - Type: `TXT` | Name: `_dmarc` | Content: `v=DMARC1; p=none;`
4. Configure the Resend API key on the Worker:
   ```bash
   cd cloud && PATH="$HOME/.local/share/node/bin:$PATH" wrangler secret put RESEND_API_KEY
   ```

Once `RESEND_API_KEY` is set, the Worker automatically sends from `RESEND_FROM` (`Vigill <hello@vigill.dev>`) for:
- Contact & sales inquiries (`POST /api/v1/contact`)
- New account welcome emails (`POST /api/v1/auth/register`)
- Team member invitations (`POST /api/v1/orgs/:orgId/members`)

## 3. Resend Inbound Receiving (`*@vigill.dev` → Personal Inbox)

1. In **Resend Dashboard → Domains → `vigill.dev`**, enable **Receiving** and add Resend's inbound `MX` record on `@` in Cloudflare DNS (**DNS only / gray cloud**).
2. In **Resend Dashboard → Webhooks → Add Webhook**:
   - **Endpoint URL:** `https://vigill.dev/api/v1/webhooks/resend`
   - **Event:** `email.received`
3. Copy the signing secret (`whsec_...`) and set the Worker secrets (both forwarding destinations **must be a non-`@vigill.dev` inbox** to prevent mail loops):
   ```bash
   cd cloud
   PATH="$HOME/.local/share/node/bin:$PATH" wrangler secret put RESEND_WEBHOOK_SECRET
   PATH="$HOME/.local/share/node/bin:$PATH" wrangler secret put INBOUND_FORWARD_TO
   PATH="$HOME/.local/share/node/bin:$PATH" wrangler secret put CONTACT_FORWARD_TO
   ```

> `POST /api/v1/webhooks/resend` verifies Svix signatures (`svix-id`, `svix-timestamp`, `svix-signature`), fails closed (`503`) until `RESEND_WEBHOOK_SECRET` is configured, and skips forwarding if `INBOUND_FORWARD_TO` ends with `@vigill.dev`.

## 4. Verify

```bash
curl -sS https://vigill.dev/api/health
dig +short MX vigill.dev      # Resend inbound MX
dig +short TXT _dmarc.vigill.dev
```
