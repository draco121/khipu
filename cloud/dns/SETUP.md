# `vigill.dev` Domain, DNS & `hello@vigill.dev` Mail Setup

## 1. Zero-Downtime Cloudflare DNS Cutover (Preserving Spacemail + Brevo)

`vigill.dev` is currently hosted on `launch1.spaceship.net` / `launch2.spaceship.net` with active **Spacemail** (`mx1/mx2.spacemail.com`) and **Brevo** DKIM/DMARC/mail records.

1. In the **Cloudflare Dashboard**, click **Add a domain** → `vigill.dev` (Free plan).
2. Choose **Import DNS records** and upload [`vigill.dev.zone`](./vigill.dev.zone).
   - Keep **all** `MX`, `TXT`, `spacemail._domainkey`, `brevo1._domainkey`, `brevo2._domainkey`, `_dmarc`, and `mail` CNAME records **DNS only (gray cloud)** so mail never breaks.
3. Cloudflare assigns two nameservers (e.g. `xxx.ns.cloudflare.com`, `yyy.ns.cloudflare.com`).
4. In **Spaceship** (or directly via the configured **Spaceship MCP** at `https://mcp.spaceship.com/mcp` after reloading MCP and finishing OAuth), replace `launch1/launch2.spaceship.net` with the two Cloudflare nameservers.
5. Once Cloudflare marks `vigill.dev` **Active**, uncomment the `routes` block in [`cloud/wrangler.toml`](../wrangler.toml):
   ```toml
   routes = [
     { pattern = "vigill.dev", custom_domain = true },
     { pattern = "www.vigill.dev", custom_domain = true }
   ]
   ```
   Then run:
   ```bash
   cd cloud && wrangler deploy
   ```
   Cloudflare automatically creates the proxied apex + `www` Worker custom domain records and issues TLS certificates.

## 2. Redirecting All Mail to `hello@vigill.dev`

### Inbound Aliases / Catch-All (Spacemail)
In **Spaceship → Spacemail → `vigill.dev` → Mailboxes → `hello@vigill.dev`**:
- Enable **Catch-all** pointing to `hello@vigill.dev` (or create aliases `support@vigill.dev`, `privacy@vigill.dev`, `security@vigill.dev`, `sales@vigill.dev`, `noreply@vigill.dev` forwarding to `hello@vigill.dev`).
- All website `mailto:` links (`Support`, `Privacy`, `Footer`) already point directly to `hello@vigill.dev`.

### Website Contact Form Forwarding (Brevo -> `hello@vigill.dev`)
`POST /api/v1/contact` stores every inquiry in Cloudflare D1 (`sales_inquiries`) **and**, when `BREVO_API_KEY` is set, forwards it immediately via your already-verified Brevo domain (`mail.vigill.dev`) to `hello@vigill.dev` with `Reply-To` set to the sender:
```bash
cd cloud && wrangler secret put BREVO_API_KEY
```
(`CONTACT_FORWARD_TO` is already set to `hello@vigill.dev` in `cloud/wrangler.toml`.)

## 3. Spaceship MCP (Already Registered)
The official remote Spaceship MCP (`https://mcp.spaceship.com/mcp`) is registered in:
- `~/.gemini/config/mcp_config.json`
- `~/.gemini/antigravity/mcp_config.json`

Reload Antigravity / MCP servers and complete Spaceship OAuth when prompted to manage `vigill.dev` DNS & nameservers directly from chat.
