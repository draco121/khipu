-- Vigill Cloud Consolidated D1 Schema (Cloudflare Workers + D1 SQLite)
-- Single unified base schema with no incremental migrations: single-account, device-capped model
-- with atomic encrypted brain files (`brain_files`) and Teams RBAC repository vaults
-- (`orgs`, `org_members`, `repo_vaults`, `team_sync_deltas`).

CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  email_verified INTEGER NOT NULL DEFAULT 0,
  terms_accepted_at TEXT NOT NULL DEFAULT '',
  privacy_accepted_at TEXT NOT NULL DEFAULT '',
  consent_version TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  device_id TEXT NOT NULL DEFAULT '',
  family_id TEXT NOT NULL DEFAULT '',
  revoked_at_ms INTEGER NOT NULL DEFAULT 0,
  revoked_ip TEXT NOT NULL DEFAULT '',
  expires_at_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_uid ON refresh_tokens(uid);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_device ON refresh_tokens(uid, device_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens(family_id);

CREATE TABLE IF NOT EXISTS email_otps (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER NOT NULL DEFAULT 0,
  created_ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_otps_email_purpose ON email_otps(email, purpose, created_at);

CREATE TABLE IF NOT EXISTS cli_handoff_codes (
  code_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  code_challenge TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cli_handoff_uid ON cli_handoff_codes(uid);

CREATE TABLE IF NOT EXISTS auth_lockouts (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider TEXT NOT NULL,
  provider_account_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  login TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (provider, provider_account_id)
);
CREATE INDEX IF NOT EXISTS idx_oauth_accounts_uid ON oauth_accounts(uid);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'login',
  link_uid TEXT NOT NULL DEFAULT '',
  pkce_verifier TEXT NOT NULL,
  nonce TEXT NOT NULL DEFAULT '',
  return_to TEXT NOT NULL DEFAULT '/app',
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_exchange_codes (
  code_hash TEXT PRIMARY KEY,
  bind_hash TEXT NOT NULL,
  uid TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  owner_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  max_devices INTEGER NOT NULL DEFAULT 2,
  max_bundles INTEGER NOT NULL DEFAULT 0,
  bundle_count INTEGER NOT NULL DEFAULT 0,
  recovery_adk_json TEXT NOT NULL DEFAULT '',
  password_adk_json TEXT NOT NULL DEFAULT '',
  polar_customer_id TEXT,
  polar_subscription_id TEXT,
  subscription_status TEXT NOT NULL DEFAULT 'free',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_accounts_polar ON accounts(polar_customer_id);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  machine_id_hash TEXT NOT NULL DEFAULT '',
  ed25519_pubkey_hex TEXT NOT NULL DEFAULT '',
  pqc_algorithm TEXT NOT NULL DEFAULT 'ml-kem-768-x25519-xchacha20poly1305',
  pqc_pubkey_hex TEXT NOT NULL DEFAULT '',
  x25519_pubkey_hex TEXT NOT NULL DEFAULT '',
  wrapped_adk_json TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  last_sync_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_devices_owner ON devices(owner_id);
CREATE INDEX IF NOT EXISTS idx_devices_owner_machine ON devices(owner_id, machine_id_hash);

-- Per-file zero-knowledge encrypted brain notes (`file_id` is an opaque 32-hex BLAKE3 hash).
CREATE TABLE IF NOT EXISTS brain_files (
  owner_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  algorithm TEXT NOT NULL DEFAULT 'xchacha20poly1305',
  nonce_hex TEXT NOT NULL,
  ciphertext_hex TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  signer_pubkey_hex TEXT NOT NULL,
  signature_hex TEXT NOT NULL,
  seq INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, file_id)
);
CREATE INDEX IF NOT EXISTS idx_brain_files_owner_seq ON brain_files(owner_id, seq);

-- Atomic 15-minute Dream lease preventing concurrent runs across online devices.
CREATE TABLE IF NOT EXISTS dream_leases (
  owner_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orgs (
  org_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS org_members (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  uid TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,
  ed25519_pubkey_hex TEXT NOT NULL DEFAULT '',
  x25519_pubkey_hex TEXT NOT NULL DEFAULT '',
  key_fingerprint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_org_members_org ON org_members(org_id);
CREATE INDEX IF NOT EXISTS idx_org_members_uid ON org_members(uid);
CREATE INDEX IF NOT EXISTS idx_org_members_email ON org_members(email);

CREATE TABLE IF NOT EXISTS repo_vaults (
  vault_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  repo_slug TEXT NOT NULL,
  webhook_secret TEXT NOT NULL,
  bundle_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_repo_vaults_org ON repo_vaults(org_id);

CREATE TABLE IF NOT EXISTS team_sync_deltas (
  doc_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  bundle_digest TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  sender_fingerprint TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 2,
  algorithm TEXT NOT NULL,
  nonce_hex TEXT NOT NULL,
  ciphertext_hex TEXT NOT NULL,
  recipients_json TEXT NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_team_sync_vault_seq ON team_sync_deltas(vault_id, seq);

CREATE TABLE IF NOT EXISTS ci_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  repo_slug TEXT NOT NULL,
  kind TEXT NOT NULL,
  branch TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  author TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ci_events_org ON ci_events(org_id, created_at);

CREATE TABLE IF NOT EXISTS upgrade_requests (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  email TEXT NOT NULL,
  requested_plan TEXT NOT NULL,
  interval TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_upgrade_requests_owner ON upgrade_requests(owner_id);

CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  plan TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  provider_event_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_billing_events_owner ON billing_events(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_events_provider_id ON billing_events(provider_event_id) WHERE provider_event_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS sales_inquiries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  team_size TEXT NOT NULL,
  topic TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  ts_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_key_ts ON rate_limits(key, ts_ms);

CREATE TABLE IF NOT EXISTS dream_configs (
  owner_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  mode TEXT NOT NULL DEFAULT 'acp',
  model TEXT NOT NULL DEFAULT '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  acp_agent TEXT NOT NULL DEFAULT 'agy',
  byok_provider TEXT NOT NULL DEFAULT 'openai',
  schedule TEXT NOT NULL DEFAULT 'daily',
  inbox_threshold INTEGER NOT NULL DEFAULT 12,
  idle_minutes INTEGER NOT NULL DEFAULT 60,
  min_hours_between_runs INTEGER NOT NULL DEFAULT 12,
  min_new_capsules INTEGER NOT NULL DEFAULT 4,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dream_runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  run_id TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL,
  model TEXT NOT NULL,
  candidates_seen INTEGER NOT NULL DEFAULT 0,
  synthesized_created INTEGER NOT NULL DEFAULT 0,
  contradictions_resolved INTEGER NOT NULL DEFAULT 0,
  stale_archived INTEGER NOT NULL DEFAULT 0,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  dry_run INTEGER NOT NULL DEFAULT 0,
  month_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dream_runs_owner_month ON dream_runs(owner_id, month_key, created_at);
CREATE INDEX IF NOT EXISTS idx_dream_runs_run_id ON dream_runs(owner_id, run_id);

CREATE TABLE IF NOT EXISTS device_telemetry (
  device_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  cli_version TEXT NOT NULL DEFAULT '',
  daemon_running INTEGER NOT NULL DEFAULT 0,
  harnesses_json TEXT NOT NULL DEFAULT '[]',
  active_capsules INTEGER NOT NULL DEFAULT 0,
  cold_capsules INTEGER NOT NULL DEFAULT 0,
  dead_ends_count INTEGER NOT NULL DEFAULT 0,
  ast_green INTEGER NOT NULL DEFAULT 0,
  ast_drifted INTEGER NOT NULL DEFAULT 0,
  ast_orphaned INTEGER NOT NULL DEFAULT 0,
  secrets_scrubbed INTEGER NOT NULL DEFAULT 0,
  auto_invariants INTEGER NOT NULL DEFAULT 0,
  recalls_total INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_telemetry_owner ON device_telemetry(owner_id);

CREATE TABLE IF NOT EXISTS org_audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  actor_uid TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_org_audit_org ON org_audit_events(org_id, created_at);

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  event_name TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  uid TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  referrer TEXT NOT NULL DEFAULT '',
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_name_time ON analytics_events(event_name, created_at);

CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  resend_id TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'outbound',
  category TEXT NOT NULL DEFAULT 'transactional',
  recipient TEXT NOT NULL,
  sender TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  uid TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  http_status INTEGER NOT NULL DEFAULT 0,
  error_detail TEXT NOT NULL DEFAULT '',
  last_event_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_logs_created ON email_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_email_logs_resend_id ON email_logs(resend_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_recipient ON email_logs(recipient, created_at);

CREATE TABLE IF NOT EXISTS admin_activity_events (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  uid TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  ip_hint TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_activity_created ON admin_activity_events(created_at);
CREATE INDEX IF NOT EXISTS idx_admin_activity_cat_time ON admin_activity_events(category, created_at);
CREATE INDEX IF NOT EXISTS idx_admin_activity_uid ON admin_activity_events(uid, created_at);

-- Personal @vigill.dev Inbox & Outbox messages (managed exclusively by vigill-work on work.vigill.dev)
CREATE TABLE IF NOT EXISTS mailbox_messages (
  id TEXT PRIMARY KEY,
  resend_id TEXT NOT NULL DEFAULT '',
  thread_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT 'inbox',
  mailbox TEXT NOT NULL DEFAULT 'hello@vigill.dev',
  from_name TEXT NOT NULL DEFAULT '',
  from_email TEXT NOT NULL,
  to_addresses TEXT NOT NULL,
  cc_addresses TEXT NOT NULL DEFAULT '',
  bcc_addresses TEXT NOT NULL DEFAULT '',
  reply_to TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  snippet TEXT NOT NULL DEFAULT '',
  text_body TEXT NOT NULL DEFAULT '',
  html_body TEXT NOT NULL DEFAULT '',
  message_id_header TEXT NOT NULL DEFAULT '',
  in_reply_to TEXT NOT NULL DEFAULT '',
  references_header TEXT NOT NULL DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  is_read INTEGER NOT NULL DEFAULT 0,
  is_starred INTEGER NOT NULL DEFAULT 0,
  delivery_status TEXT NOT NULL DEFAULT 'received',
  error_detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mailbox_folder_time ON mailbox_messages(folder, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mailbox_thread ON mailbox_messages(thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_mailbox_resend_id ON mailbox_messages(resend_id);
CREATE INDEX IF NOT EXISTS idx_mailbox_addr ON mailbox_messages(mailbox, folder, created_at DESC);

-- Mobile-to-desktop install reminder leads (POST /api/v1/send-install-link)
CREATE TABLE IF NOT EXISTS install_reminders (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  os_hint TEXT NOT NULL DEFAULT 'unix',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  utm_content TEXT NOT NULL DEFAULT '',
  user_agent_kind TEXT NOT NULL DEFAULT 'mobile',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_install_reminders_email ON install_reminders(email, created_at);
