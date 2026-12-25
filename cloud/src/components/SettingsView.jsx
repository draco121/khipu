import React, { useState } from 'react';
import { AlertTriangle, Check, Download, HardDrive, KeyRound, Save, Trash2, User } from 'lucide-react';
import { applySessionTokens, updateCachedDisplayName } from '../auth.js';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Field, Input, PasswordInput } from './ui/Input.jsx';
import { friendlyError } from '../lib/errors.js';

function formatBytes(hexTotal) {
  const bytes = Math.floor(hexTotal / 2);
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export default function SettingsView({
  user,
  account,
  deltas,
  onRefreshWorkspace,
  onAccountDeleted,
  onOpenCookiePreferences,
  onNotice,
  onError,
}) {
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipeConfirm, setWipeConfirm] = useState('');
  const [wiping, setWiping] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const totalHexLen = deltas.reduce((s, d) => s + (d.ciphertextHex?.length || 0), 0);

  async function handleSaveProfile(e) {
    e.preventDefault();
    onError(null);
    const trimmed = displayName.trim();
    if (!trimmed) {
      onError('Display name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/v1/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ displayName: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(friendlyError(data, 'Could not update profile.'));
        return;
      }
      updateCachedDisplayName(data.displayName);
      onNotice('Profile updated.', 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    onError(null);
    if (newPassword.length < 8) {
      onError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      onError('New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/v1/auth/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(friendlyError(data, 'Could not update password.'));
        return;
      }
      if (data.idToken && data.refreshToken) {
        applySessionTokens(data.idToken, data.refreshToken);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotice('Password changed. Other signed-in sessions were revoked.', 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleWipeCloud(e) {
    e.preventDefault();
    onError(null);
    if (wipeConfirm.trim() !== 'WIPE') {
      onError('Type WIPE in capital letters to confirm.');
      return;
    }
    setWiping(true);
    try {
      const token = await user.getIdToken(true);
      const res = await fetch('/api/v1/sync/wipe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirm: 'WIPE' }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(friendlyError(data, 'Could not wipe cloud ciphertext.'));
        return;
      }
      setWipeConfirm('');
      setWipeOpen(false);
      await onRefreshWorkspace();
      onNotice(`Deleted ${data.deleted} cloud backups. Local ledgers were not touched.`, 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not wipe cloud ciphertext.');
    } finally {
      setWiping(false);
    }
  }

  async function handleExportData() {
    onError(null);
    setExporting(true);
    try {
      const token = await user.getIdToken(true);
      const res = await fetch('/api/v1/account/export', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        onError(friendlyError(data, 'Could not export your data.'));
        return;
      }
      const blob = await res.blob();
      const dateStamp = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vigill-data-export-${dateStamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotice('Your account data export (JSON) has been downloaded.', 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not export your data.');
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteAccount(e) {
    e.preventDefault();
    onError(null);
    if (deleteConfirm.trim() !== 'DELETE') {
      onError('Type DELETE in capital letters to confirm.');
      return;
    }
    if (!deletePassword) {
      onError('Enter your current password to confirm deletion.');
      return;
    }
    setDeletingAccount(true);
    try {
      const token = await user.getIdToken(true);
      const res = await fetch('/api/v1/account', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ password: deletePassword, confirm: 'DELETE' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(friendlyError(data, 'Could not delete your account.'));
        return;
      }
      setDeletePassword('');
      setDeleteConfirm('');
      setDeleteOpen(false);
      if (onAccountDeleted) {
        await onAccountDeleted();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete your account.');
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-8">
      <header className="border-b border-border/60 pb-5">
        <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Settings</h1>
        <p className="mt-1 text-[0.875rem] text-muted-foreground">
          Manage your profile, password, and encrypted cloud storage.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
      {/* Profile */}
      <section className="flex flex-col rounded-[20px] border border-border/70 bg-surface-low p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-2 text-[1rem] font-medium tracking-[-0.02em] text-foreground">
            <User size={15} strokeWidth={2} aria-hidden="true" />
            <span>Account profile</span>
          </h2>
          <Badge variant="default" className="capitalize">
            {account?.plan || 'free'} plan
          </Badge>
        </div>

        <form onSubmit={handleSaveProfile} className="flex flex-1 flex-col space-y-4">
          <Field label="Display name">
            <Input
              type="text"
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>
          <Field label="Email address">
            <Input type="email" value={user?.email || ''} disabled />
          </Field>
          <div className="pt-1 mt-auto">
            <Button type="submit" variant="primary" size="sm" disabled={savingProfile}>
              <Save size={14} aria-hidden="true" />
              <span>{savingProfile ? 'Saving...' : 'Save profile'}</span>
            </Button>
          </div>
        </form>
      </section>

      {/* Password */}
      <section className="flex flex-col rounded-[20px] border border-border/70 bg-surface-low p-6 space-y-4">
        <h2 className="inline-flex items-center gap-2 text-[1rem] font-medium tracking-[-0.02em] text-foreground">
          <KeyRound size={15} strokeWidth={2} aria-hidden="true" />
          <span>Change password</span>
        </h2>
        <form onSubmit={handleChangePassword} className="flex flex-1 flex-col space-y-4">
          <Field label="Current password">
            <PasswordInput
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
          <Field label="New password">
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
          <Field label="Confirm new password">
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </Field>
          <div className="pt-1 mt-auto">
            <Button type="submit" variant="secondary" size="sm" disabled={savingPassword}>
              <Check size={14} aria-hidden="true" />
              <span>{savingPassword ? 'Updating...' : 'Update password'}</span>
            </Button>
          </div>
        </form>
      </section>
      </div>

      {/* Zero-knowledge cloud data wipe */}
      <section className="space-y-4 border-t border-border/60 pt-7">
        <h2 className="inline-flex items-center gap-2 text-[1rem] font-medium tracking-[-0.02em] text-foreground">
          <HardDrive size={15} strokeWidth={2} aria-hidden="true" />
          <span>Cloud ciphertext storage</span>
        </h2>
        <dl className="grid grid-cols-2 gap-3.5 max-w-[32.5rem]">
          <div className="rounded-[16px] border border-border/70 bg-surface-low p-4">
            <dt className="text-[0.75rem] text-muted-foreground">Encrypted bundles</dt>
            <dd className="mt-1.5 font-mono text-[1.375rem] font-medium text-foreground tabular-nums leading-none">
              {deltas.length}
            </dd>
          </div>
          <div className="rounded-[16px] border border-border/70 bg-surface-low p-4">
            <dt className="text-[0.75rem] text-muted-foreground">Relay storage used</dt>
            <dd className="mt-1.5 font-mono text-[1.375rem] font-medium text-foreground tabular-nums leading-none">
              {formatBytes(totalHexLen)}
            </dd>
          </div>
        </dl>

        <div className="rounded-[16px] border border-border/70 bg-bad-soft p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-[52ch]">
              <div className="inline-flex items-center gap-2 text-[0.8438rem] font-semibold text-bad-text">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>Wipe cloud ciphertext</span>
              </div>
              <p className="text-[0.7812rem] text-ink-2 leading-relaxed">
                Permanently deletes all encrypted sync bundles stored on Vigill Cloud. Your local{' '}
                <code className="font-mono text-[0.7188rem]">~/.vigill/ledger.jsonl</code> files on
                each laptop stay intact.
              </p>
            </div>
            {!wipeOpen && (
              <Button variant="danger" size="sm" onClick={() => setWipeOpen(true)}>
                <Trash2 size={13} aria-hidden="true" />
                <span>Wipe cloud data</span>
              </Button>
            )}
          </div>

          {wipeOpen && (
            <form onSubmit={handleWipeCloud} className="pt-3 border-t border-destructive/25 flex flex-wrap items-end gap-3 animate-swap-in motion-reduce:animate-none">
              <Field label="Type WIPE to confirm" className="w-[220px]">
                <Input
                  type="text"
                  value={wipeConfirm}
                  onChange={(e) => setWipeConfirm(e.target.value)}
                  placeholder="WIPE"
                  className="font-mono uppercase"
                />
              </Field>
              <Button type="submit" variant="danger" size="md" disabled={wiping || wipeConfirm.trim() !== 'WIPE'}>
                {wiping ? 'Wiping...' : 'Confirm wipe'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => {
                  setWipeOpen(false);
                  setWipeConfirm('');
                }}
              >
                Cancel
              </Button>
            </form>
          )}
        </div>
      </section>

      {/* DPDP / GDPR Data Portability & Erasure */}
      <section className="space-y-4 border-t border-border/60 pt-7">
        <h2 className="inline-flex items-center gap-2 font-display text-[1rem] font-bold text-ink">
          <Download size={15} strokeWidth={2.2} aria-hidden="true" />
          <span>Data export &amp; account deletion (DPDP / GDPR)</span>
        </h2>

        <div className="rounded-[16px] border border-border/70 bg-surface-low p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-[52ch]">
            <div className="text-[0.8438rem] font-semibold text-ink">Export my data (JSON)</div>
            <p className="text-[0.7812rem] text-ink-2 leading-relaxed">
              Download your profile, consent history, devices, billing records, Dream logs, and
              encrypted sync metadata in one portable JSON file.
            </p>
          </div>
          <Button variant="secondary" size="sm" disabled={exporting} onClick={handleExportData}>
            <Download size={13} aria-hidden="true" />
            <span>{exporting ? 'Preparing...' : 'Export JSON'}</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-border/70 bg-surface-low p-4">
          <div className="space-y-1 max-w-[52ch]">
            <div className="text-[0.8438rem] font-medium text-foreground">
              Cookie &amp; privacy preferences
            </div>
            <p className="text-[0.7812rem] text-muted-foreground leading-relaxed">
              Essential cookies keep your session secure. Update your choice for optional analytics anytime.
            </p>
          </div>
          {onOpenCookiePreferences && (
            <Button variant="secondary" size="sm" onClick={onOpenCookiePreferences}>
              <span>Manage cookies</span>
            </Button>
          )}
        </div>

        <div className="rounded-[16px] border border-border/70 bg-bad-soft p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-[52ch]">
              <div className="inline-flex items-center gap-2 text-[0.8438rem] font-semibold text-bad-text">
                <Trash2 size={14} aria-hidden="true" />
                <span>Delete account &amp; all data</span>
              </div>
              <p className="text-[0.7812rem] text-ink-2 leading-relaxed">
                Permanently deletes your Vigill Cloud account, active subscriptions, devices, owned
                team vaults, and encrypted backups. Local ledgers on your laptops remain untouched.
              </p>
            </div>
            {!deleteOpen && (
              <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={13} aria-hidden="true" />
                <span>Delete account</span>
              </Button>
            )}
          </div>

          {deleteOpen && (
            <form onSubmit={handleDeleteAccount} className="pt-3 border-t border-bad/25 flex flex-wrap items-end gap-3 animate-swap-in motion-reduce:animate-none">
              <Field label="Current password" className="w-[220px]">
                <PasswordInput
                  required
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                />
              </Field>
              <Field label="Type DELETE to confirm" className="w-[220px]">
                <Input
                  type="text"
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder="DELETE"
                  className="font-mono uppercase"
                />
              </Field>
              <Button
                type="submit"
                variant="danger"
                size="md"
                disabled={deletingAccount || deleteConfirm.trim() !== 'DELETE' || !deletePassword}
              >
                {deletingAccount ? 'Deleting...' : 'Permanently delete'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => {
                  setDeleteOpen(false);
                  setDeletePassword('');
                  setDeleteConfirm('');
                }}
              >
                Cancel
              </Button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
