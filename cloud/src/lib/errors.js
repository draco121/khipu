// Maps API error codes to short, plain-English messages.
const MESSAGES = {
  code_not_found: 'That code was not found. Check the code in your terminal and try again.',
  code_expired: 'That code expired. Run vigill login again to get a new one.',
  invalid_code_format: 'Codes look like ABCD-2345.',
  invalid_credentials: 'Wrong email or password.',
  email_exists: 'An account with this email already exists. Sign in instead.',
  invalid_email: 'Enter a valid email address.',
  invalid_password: 'Password must be at least 8 characters.',
  invalid_key_fingerprint: 'Fingerprint must be 16 characters (0 to 9, a to f). Run vigill whoami to find it.',
  invalid_ed25519_pubkey: 'Paste the full output of vigill team identity.',
  invalid_x25519_pubkey: 'Paste the full output of vigill team identity.',
  invalid_repo_slug: 'Use the owner/repo format, for example acme/api.',
  invalid_org_name: 'Enter a team name.',
  invalid_name: 'Enter a valid name.',
  rate_limited: 'Too many attempts. Wait a minute and try again.',
  rbac_denied: 'Only team owners and admins can do this.',
  org_access_denied: 'You do not have access to this team.',
  device_not_found: 'That device no longer exists.',
  device_revoked: 'This device was revoked. Restore it first.',
  vault_not_found: 'That vault no longer exists.',
  cannot_delete_last_vault: 'You must keep at least one vault. Create another vault before deleting this one.',
  invalid_compact_target: 'Could not compact backups. Try again.',
  invalid_dream_model: 'Selected model is not available for managed dreaming.',
  invalid_dream_mode: 'Choose Managed, BYOK, ACP, or Local.',
  byok_key_not_allowed_in_cloud: 'API keys stay on your computer only. Configure your key with the local CLI.',
  dream_ai_unavailable: 'Managed dreaming is temporarily unavailable. Try again shortly.',
  oauth_denied: 'Sign-in was canceled.',
  oauth_state_invalid: 'Sign-in session expired. Please try again.',
  oauth_email_unverified: 'Your OAuth provider account does not have a verified email address.',
  oauth_unverified_account_exists: 'An unverified account with this email already exists. Sign in with your email and verify it first, or reset your password.',
  oauth_already_linked: 'This provider account is already linked to another Vigill account.',
  oauth_provider_error: 'Could not verify your account with the provider. Please try again.',
  cannot_unlink_last_auth_method: 'Set a password or connect another sign-in provider before disconnecting this one.',
  step_up_required: 'Enter the 6-digit security code sent to your email to confirm.',
  internal_error: 'Server error. Wait a moment and try again.',
};

export function friendlyError(payload, fallback = 'Request could not be completed. Check your connection and try again.') {
  if (!payload) return fallback;
  if (
    payload.error === 'device_quota_exceeded' ||
    payload.error === 'bundle_quota_exceeded' ||
    payload.error === 'dream_quota_exceeded' ||
    payload.error === 'dream_plan_required'
  ) {
    return payload.message || 'Plan limit reached. Upgrade or try another mode.';
  }
  if (payload.error === 'invalid_name' && payload.message) {
    return payload.message;
  }
  return MESSAGES[payload.error] || payload.message || fallback;
}
