-- Khipu Cloud D1 Schema (Cloudflare Workers + D1 SQLite)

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
  expires_at_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_uid ON refresh_tokens(uid);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_device ON refresh_tokens(uid, device_id);

CREATE TABLE IF NOT EXISTS accounts (
  owner_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  max_devices INTEGER NOT NULL DEFAULT 2,
  max_bundles INTEGER NOT NULL DEFAULT 100,
  bundle_count INTEGER NOT NULL DEFAULT 0,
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
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  last_sync_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_devices_owner ON devices(owner_id);

CREATE TABLE IF NOT EXISTS sync_deltas (
  doc_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  algorithm TEXT NOT NULL,
  nonce_hex TEXT NOT NULL,
  ciphertext_hex TEXT NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0,
  bundle_digest TEXT NOT NULL,
  seq INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_deltas_owner_seq ON sync_deltas(owner_id, seq);

CREATE TABLE IF NOT EXISTS cli_auth_requests (
  code TEXT PRIMARY KEY,
  poll_secret_hash TEXT NOT NULL,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at_ms INTEGER NOT NULL,
  uid TEXT,
  email TEXT,
  device_id TEXT,
  id_token TEXT,
  refresh_token TEXT,
  api_key TEXT,
  created_at TEXT NOT NULL,
  approved_at TEXT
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
  idle_minutes INTEGER NOT NULL DEFAULT 60,
  min_hours_between_runs INTEGER NOT NULL DEFAULT 12,
  min_new_capsules INTEGER NOT NULL DEFAULT 4,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dream_runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS user_vaults (
  vault_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  pqc_algorithm TEXT NOT NULL DEFAULT 'ml-kem-768-x25519-xchacha20poly1305',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_vaults_owner ON user_vaults(owner_id, created_at);

CREATE TABLE IF NOT EXISTS device_vaults (
  device_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  pqc_algorithm TEXT NOT NULL DEFAULT 'ml-kem-768-x25519-xchacha20poly1305',
  pqc_pubkey_hex TEXT NOT NULL DEFAULT '',
  x25519_pubkey_hex TEXT NOT NULL DEFAULT '',
  bound_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_vaults_owner_vault ON device_vaults(owner_id, vault_id);

CREATE TABLE IF NOT EXISTS vault_sync_deltas (
  doc_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 3,
  algorithm TEXT NOT NULL,
  bundle_json TEXT NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0,
  bundle_digest TEXT NOT NULL,
  seq INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vault_sync_deltas_vault_seq ON vault_sync_deltas(owner_id, vault_id, seq);
