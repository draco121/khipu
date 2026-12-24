import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  GitBranch,
  KeyRound,
  Lock,
  Plus,
  Send,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { friendlyError } from '../lib/errors.js';
import { getEntitlements } from '../lib/entitlements.js';

function parseIdentity(text) {
  const fp = text.match(/fingerprint:\s*([0-9a-f]{16})/i);
  const ed = text.match(/ed25519[^:]*:\s*([0-9a-f]{64})/i);
  const x = text.match(/x25519[^:]*:\s*([0-9a-f]{64})/i);
  if (!fp || !ed || !x) return null;
  return { fp: fp[1].toLowerCase(), ed: ed[1].toLowerCase(), x: x[1].toLowerCase() };
}

export default function TeamsView({
  user,
  account = null,
  ensureSignedIn,
  onUpgrade,
  onNotice,
  onError,
  copiedId,
  onCopy,
}) {
  const [orgs, setOrgs] = useState([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [details, setDetails] = useState(null);
  const [loadingOrgs, setLoadingOrgs] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [busy, setBusy] = useState(false);

  const [showOrgForm, setShowOrgForm] = useState(false);
  const [orgName, setOrgName] = useState('');

  const [showMemberForm, setShowMemberForm] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState('member');
  const [memberIdentity, setMemberIdentity] = useState('');
  const [showKeyFields, setShowKeyFields] = useState(false);
  const [testingVaultId, setTestingVaultId] = useState(null);
  const parsedIdentity = parseIdentity(memberIdentity);

  const [showVaultForm, setShowVaultForm] = useState(false);
  const [repoSlug, setRepoSlug] = useState('');
  const [freshVaultSecret, setFreshVaultSecret] = useState(null);

  const authedFetch = useCallback(
    async (url, options = {}) => {
      const activeUser = user || (await ensureSignedIn());
      if (!activeUser) return null;
      const idToken = await activeUser.getIdToken();
      const res = await fetch(url, {
        ...options,
        headers: {
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          Authorization: `Bearer ${idToken}`,
          ...(options.headers || {}),
        },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(friendlyError(payload, 'Team request failed.'));
      }
      return payload;
    },
    [user, ensureSignedIn]
  );

  const loadOrgs = useCallback(async () => {
    if (!user) return;
    setLoadingOrgs(true);
    try {
      const data = await authedFetch('/api/v1/orgs');
      if (!data) return;
      const list = data.orgs || [];
      setOrgs(list);
      setSelectedOrgId((curr) =>
        curr && list.some((o) => o.id === curr) ? curr : list[0]?.id || ''
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load teams.');
    } finally {
      setLoadingOrgs(false);
    }
  }, [user, authedFetch, onError]);

  const loadDetails = useCallback(
    async (orgId) => {
      if (!user || !orgId) {
        setDetails(null);
        return;
      }
      setLoadingDetails(true);
      try {
        const data = await authedFetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/details`);
        if (data) setDetails(data);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Could not load team details.');
      } finally {
        setLoadingDetails(false);
      }
    },
    [user, authedFetch, onError]
  );

  useEffect(() => {
    loadOrgs();
  }, [loadOrgs]);

  useEffect(() => {
    if (selectedOrgId) loadDetails(selectedOrgId);
  }, [selectedOrgId, loadDetails]);

  async function handleCreateOrg(e) {
    e.preventDefault();
    onError(null);
    const trimmed = orgName.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const created = await authedFetch('/api/v1/orgs', {
        method: 'POST',
        body: JSON.stringify({ name: trimmed }),
      });
      if (!created) return;
      setOrgName('');
      setShowOrgForm(false);
      await loadOrgs();
      setSelectedOrgId(created.id);
      onNotice(`Created team "${created.name}".`, 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create team.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e) {
    e.preventDefault();
    onError(null);
    if (!selectedOrgId) return;
    if (memberIdentity.trim() && !parsedIdentity) {
      onError('Paste all 3 lines from vigill team identity, or clear the box for an email invite.');
      return;
    }
    setBusy(true);
    try {
      const res = await authedFetch(`/api/v1/orgs/${encodeURIComponent(selectedOrgId)}/members`, {
        method: 'POST',
        body: JSON.stringify({
          email: memberEmail.trim(),
          displayName: memberName.trim(),
          role: memberRole,
          ed25519PubkeyHex: parsedIdentity?.ed || '',
          x25519PubkeyHex: parsedIdentity?.x || '',
          keyFingerprint: parsedIdentity?.fp || '',
        }),
      });
      setMemberEmail('');
      setMemberName('');
      setMemberIdentity('');
      setShowKeyFields(false);
      setShowMemberForm(false);
      await loadDetails(selectedOrgId);
      onNotice(
        res?.status === 'pending_keys'
          ? 'Invited teammate by email (awaiting public keys).'
          : 'Added teammate to team.',
        'ok'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not add teammate.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestWebhook(vault) {
    if (!selectedOrgId) return;
    onError(null);
    setTestingVaultId(vault.id);
    try {
      await authedFetch(
        `/api/v1/orgs/${encodeURIComponent(selectedOrgId)}/vaults/${encodeURIComponent(vault.id)}/test-webhook`,
        { method: 'POST' }
      );
      await loadDetails(selectedOrgId);
      onNotice(`Sent verification signal to ${vault.repoSlug}. Check CI signals tab.`, 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not send test webhook event.');
    } finally {
      setTestingVaultId(null);
    }
  }

  async function handleToggleMember(member) {
    onError(null);
    const nextStatus = member.status === 'active' ? 'revoked' : 'active';
    try {
      await authedFetch(
        `/api/v1/orgs/${encodeURIComponent(selectedOrgId)}/members/${encodeURIComponent(member.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      await loadDetails(selectedOrgId);
      onNotice(
        nextStatus === 'revoked'
          ? `Revoked access for "${member.email}".`
          : `Restored access for "${member.email}".`,
        nextStatus === 'revoked' ? 'warn' : 'ok'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update member.');
    }
  }

  async function handleCreateVault(e) {
    e.preventDefault();
    onError(null);
    if (!selectedOrgId) return;
    setBusy(true);
    try {
      const created = await authedFetch(
        `/api/v1/orgs/${encodeURIComponent(selectedOrgId)}/vaults`,
        {
          method: 'POST',
          body: JSON.stringify({ repoSlug: repoSlug.trim() }),
        }
      );
      if (!created) return;
      setRepoSlug('');
      setShowVaultForm(false);
      setFreshVaultSecret({
        repoSlug: created.repoSlug,
        webhookUrl: created.webhookUrl,
        webhookSecret: created.webhookSecret,
      });
      await loadDetails(selectedOrgId);
      onNotice(`Created vault for ${created.repoSlug}. Save the secret shown below.`, 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create vault.');
    } finally {
      setBusy(false);
    }
  }

  const ent = getEntitlements(account);
  const teamUnlocked = ent.teams;
  const canManage = teamUnlocked && (details?.myRole === 'owner' || details?.myRole === 'admin');

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-[1.5rem] font-semibold text-ink">Teams</h1>
            {!teamUnlocked && (
              <Badge variant="accent">
                <Lock size={11} aria-hidden="true" />
                <span>Team plan</span>
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Share verified project decisions across teammates. Drafts stay private.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {orgs.length > 0 && (
            <Select
              aria-label="Select team"
              value={selectedOrgId}
              onChange={(e) => {
                setSelectedOrgId(e.target.value);
                setFreshVaultSecret(null);
              }}
              className="w-auto min-w-[180px] h-9 text-[0.8125rem]"
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
          )}
          {details?.myRole && (
            <Badge variant="accent" className="capitalize">
              {details.myRole}
            </Badge>
          )}
          {teamUnlocked && orgs.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setShowOrgForm((v) => !v)}>
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>{showOrgForm ? 'Close' : 'New team'}</span>
            </Button>
          )}
        </div>
      </div>

      {teamUnlocked && showOrgForm && (
        <form onSubmit={handleCreateOrg} className="border-b border-border/60 pb-5 flex flex-wrap items-end gap-3 animate-swap-in motion-reduce:animate-none">
          <Field label="Team name" className="min-w-[260px]">
            <Input
              type="text"
              maxLength={64}
              placeholder="Acme Platform"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" disabled={busy}>
            Create team
          </Button>
          <Button variant="ghost" onClick={() => setShowOrgForm(false)}>
            Cancel
          </Button>
        </form>
      )}

      {loadingOrgs ? (
        <div className="py-12 text-[0.875rem] text-muted-foreground">Loading teams...</div>
      ) : !teamUnlocked && orgs.length === 0 ? (
        <div className="rounded-[20px] border border-border/60 bg-surface-low p-6 sm:p-8 space-y-5">
          <Badge variant="accent">
            <Lock size={11} aria-hidden="true" />
            <span>Locked · Team plan</span>
          </Badge>
          <div className="space-y-2">
            <h2 className="font-display text-[1.25rem] font-semibold text-ink">
              Teams requires the Team plan
            </h2>
            <p className="text-[0.875rem] text-muted-foreground leading-relaxed max-w-[60ch]">
              Upgrade to Team ($25/seat/mo) to unlock shared post-quantum repository vaults, GitHub
              PR &amp; CI webhooks, role-based access control, and instant offboarding revocation.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={onUpgrade}>
            <Lock size={14} strokeWidth={1.9} aria-hidden="true" />
            <span>Unlock with Team plan</span>
          </Button>
        </div>
      ) : orgs.length === 0 ? (
        showOrgForm ? null : (
        <div className="rounded-[20px] border border-border/60 bg-surface-low p-6 sm:p-8 space-y-4">
          <h2 className="font-display text-[1.125rem] font-semibold text-ink">No teams yet</h2>
          <p className="text-[0.875rem] text-muted-foreground leading-relaxed max-w-[52ch]">
            Share repository memory and merged PR updates with your engineers.
          </p>
          <Button variant="primary" size="sm" onClick={() => setShowOrgForm(true)}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span>Create team</span>
          </Button>
        </div>
        )
      ) : (
        <>
        {!teamUnlocked && (
          <div className="rounded-[16px] border border-border/70 bg-accent-soft px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-2.5 text-[0.8125rem] text-ink-2 max-w-[62ch]">
              <Lock size={14} strokeWidth={2} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Read-only view on the {ent.label} plan. Creating teams, adding members, managing
                vaults, and sending webhooks require the Team plan.
              </span>
            </div>
            <Button variant="primary" size="sm" onClick={onUpgrade}>
              <span>Upgrade to Team</span>
            </Button>
          </div>
        )}
        <Tabs defaultValue="vaults" className="space-y-6">
          <TabsList variant="underline" className="w-full">
            <TabsTrigger value="vaults">
              Vaults ({details?.vaults?.length || 0})
            </TabsTrigger>
            <TabsTrigger value="members">
              Members ({details?.members?.length || 0})
            </TabsTrigger>
            <TabsTrigger value="signals">
              CI signals ({details?.ciEvents?.length || 0})
            </TabsTrigger>
            <TabsTrigger value="audit">
              Audit log ({details?.auditEvents?.length || 0})
            </TabsTrigger>
          </TabsList>

          {/* Vaults tab */}
          <TabsContent value="vaults" className="space-y-5">
            {canManage && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[0.8125rem] text-muted-foreground">
                  Connect a repository to receive GitHub PR and CI updates.
                </p>
                <Button variant="secondary" size="sm" onClick={() => setShowVaultForm((v) => !v)}>
                  <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{showVaultForm ? 'Close' : 'Add repository'}</span>
                </Button>
              </div>
            )}

            {showVaultForm && canManage && (
              <form onSubmit={handleCreateVault} className="border-y border-border/60 py-4 flex flex-wrap items-end gap-3 animate-swap-in">
                <Field label="Repository (owner/repo)" className="min-w-[260px]">
                  <Input
                    type="text"
                    placeholder="acme/payments-api"
                    value={repoSlug}
                    onChange={(e) => setRepoSlug(e.target.value)}
                  />
                </Field>
                <Button type="submit" variant="primary" disabled={busy}>
                  Create vault
                </Button>
              </form>
            )}

            {freshVaultSecret && (
              <div className="rounded-[16px] border border-border/70 bg-accent-soft px-4 py-4 space-y-3 animate-swap-in">
                <div>
                  <div className="text-[0.8125rem] font-bold text-primary">
                    Add this webhook to {freshVaultSecret.repoSlug} on GitHub
                  </div>
                  <p className="mt-1 text-[0.75rem] text-muted-foreground">
                    Repository settings, then Webhooks. The secret is shown only once.
                  </p>
                </div>
                <dl className="space-y-2">
                  {[
                    ['wh-url', 'Payload URL', freshVaultSecret.webhookUrl, 'text-ink-2'],
                    ['wh-sec', 'Secret', freshVaultSecret.webhookSecret, 'text-cool'],
                  ].map(([id, label, value, tone]) => (
                    <div key={id} className="grid grid-cols-[96px_1fr_auto] items-center gap-3">
                      <dt className="text-[0.75rem] text-muted-foreground">{label}</dt>
                      <dd className={`font-mono text-[0.75rem] break-all ${tone}`}>{value}</dd>
                      <Button variant="ghost" size="sm" aria-label={`Copy ${label}`} onClick={() => onCopy(id, value)}>
                        {copiedId === id ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
                      </Button>
                    </div>
                  ))}
                </dl>
                <Button variant="secondary" size="sm" onClick={() => setFreshVaultSecret(null)}>
                  Done
                </Button>
              </div>
            )}

            {loadingDetails || !details ? (
              <div className="py-8 text-[0.875rem] text-muted-foreground">Loading vaults...</div>
            ) : details.vaults.length === 0 ? (
              <div className="py-10 text-[0.875rem] text-muted-foreground">No repository vaults yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border/60 text-[0.75rem] font-medium text-muted-foreground">
                      <th className="py-3 pr-4">Repository</th>
                      <th className="py-3 px-4">Bundles</th>
                      <th className="py-3 pl-4 text-right">Webhook</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {details.vaults.map((v) => (
                      <tr key={v.id}>
                        <td className="py-3.5 pr-4 font-mono text-[0.8125rem] text-ink">
                          <span className="inline-flex items-center gap-2">
                            <GitBranch size={14} strokeWidth={2.2} className="text-primary" aria-hidden="true" />
                            <span>{v.repoSlug}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[0.8125rem] tabular-nums text-ink-2">
                          {v.bundleCount}
                        </td>
                        <td className="py-3.5 pl-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={testingVaultId === v.id}
                                onClick={() => handleTestWebhook(v)}
                              >
                                <Send size={13} aria-hidden="true" />
                                <span>{testingVaultId === v.id ? 'Recording...' : 'Record test event'}</span>
                              </Button>
                            )}
                            <Button variant="ghost" size="sm" onClick={() => onCopy(`wh-${v.id}`, v.webhookUrl)}>
                              {copiedId === `wh-${v.id}` ? (
                                <>
                                  <Check size={13} className="text-ok" aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={13} aria-hidden="true" />
                                  <span>Copy URL</span>
                                </>
                              )}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* Members tab */}
          <TabsContent value="members" className="space-y-5">
            {canManage && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[0.8125rem] text-muted-foreground">
                  Manage who can push and pull shared team memory.
                </p>
                <Button variant="secondary" size="sm" onClick={() => setShowMemberForm((v) => !v)}>
                  <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{showMemberForm ? 'Close' : 'Invite member'}</span>
                </Button>
              </div>
            )}

            {showMemberForm && canManage && (
              <form onSubmit={handleAddMember} className="border-y border-border/60 py-5 space-y-4 animate-swap-in">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label="Email">
                    <Input
                      type="email"
                      required
                      placeholder="teammate@company.com"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                    />
                  </Field>
                  <Field label="Name">
                    <Input
                      type="text"
                      placeholder="Bob"
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                    />
                  </Field>
                  <Field label="Role">
                    <Select value={memberRole} onChange={(e) => setMemberRole(e.target.value)}>
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </Select>
                  </Field>
                </div>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowKeyFields((v) => !v)}
                    className="text-[0.7812rem] font-medium text-ink-2 hover:text-accent transition-colors cursor-pointer"
                  >
                    {showKeyFields
                      ? 'Hide public key fields'
                      : 'Advanced: paste teammate public keys now (optional)'}
                  </button>

                  {showKeyFields ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="team-member-identity" className="text-[0.75rem] font-bold text-ink">
                          Teammate identity
                        </label>
                        <span className="inline-flex items-center gap-2 text-[0.75rem] text-muted-foreground">
                          <span>Ask them to run</span>
                          <button
                            type="button"
                            onClick={() => onCopy('team-identity', 'vigill team identity')}
                            className="inline-flex items-center gap-1.5 rounded-[10px] border border-border/60 bg-bay px-2.5 py-1 font-mono text-[0.75rem] text-bay-ink hover:border-bay-muted cursor-pointer"
                          >
                            <span>vigill team identity</span>
                            {copiedId === 'team-identity' ? <Check size={12} className="text-ok-bay" /> : <Copy size={12} />}
                          </button>
                        </span>
                      </div>
                      <Textarea
                        id="team-member-identity"
                        rows={3}
                        spellCheck={false}
                        placeholder={'Key fingerprint: 9b17c720db2e1079\nEd25519 pubkey: dd39...\nX25519 pubkey: 4ec8...'}
                        value={memberIdentity}
                        onChange={(e) => setMemberIdentity(e.target.value)}
                        className="font-mono text-[0.75rem]"
                      />
                      <div className={`text-[0.75rem] ${parsedIdentity ? 'text-ok-text' : 'text-muted-foreground'}`}>
                        {parsedIdentity
                          ? `Keys found for fingerprint ${parsedIdentity.fp}.`
                          : 'Paste all 3 lines to activate decryption right away, or leave blank to invite by email.'}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[0.75rem] text-muted-foreground">
                      Inviting by email adds the member as <strong>Pending key</strong>. You can attach
                      their keys later once they run <code className="font-mono">vigill team identity</code>.
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={busy || !memberEmail.trim() || (memberIdentity.trim().length > 0 && !parsedIdentity)}
                  >
                    {parsedIdentity ? 'Add member' : 'Invite by email'}
                  </Button>
                  <Button variant="ghost" onClick={() => setShowMemberForm(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {loadingDetails || !details ? (
              <div className="py-8 text-[0.875rem] text-muted-foreground">Loading members...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border/60 text-[0.75rem] font-medium text-muted-foreground">
                      <th className="py-3 pr-4">Member</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Key</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 pl-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {details.members.map((m) => {
                      const isActive = m.status === 'active';
                      return (
                        <tr key={m.id}>
                          <td className="py-3.5 pr-4">
                            <div className="font-medium text-ink">{m.displayName}</div>
                            <div className="text-[0.75rem] text-muted-foreground">{m.email}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <Badge variant="cool" className="capitalize">{m.role}</Badge>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-[0.75rem] text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5">
                              <KeyRound size={12} strokeWidth={1.75} aria-hidden="true" />
                              <span>{m.keyFingerprint ? m.keyFingerprint : 'Pending'}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <Badge variant={isActive ? 'ok' : m.status === 'pending_keys' ? 'accent' : 'bad'}>
                              {isActive ? 'Active' : m.status === 'pending_keys' ? 'Pending key' : 'Revoked'}
                            </Badge>
                          </td>
                          <td className="py-3.5 pl-4 text-right">
                            {canManage && m.role !== 'owner' ? (
                              <Button variant="ghost" size="sm" onClick={() => handleToggleMember(m)}>
                                {isActive ? (
                                  <>
                                    <ShieldOff size={13} aria-hidden="true" />
                                    <span>Revoke</span>
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck size={13} aria-hidden="true" />
                                    <span>Restore</span>
                                  </>
                                )}
                              </Button>
                            ) : (
                              <span className="text-[0.75rem] text-muted-foreground">Owner</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* CI signals tab */}
          <TabsContent value="signals">
            {details && details.ciEvents.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border/60 text-[0.75rem] font-medium text-muted-foreground">
                      <th className="py-3 pr-4">Type</th>
                      <th className="py-3 px-4">Repository</th>
                      <th className="py-3 px-4">Summary</th>
                      <th className="py-3 pl-4">Branch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {details.ciEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-3.5 pr-4">
                          <Badge variant={ev.kind === 'pr_merged' ? 'ok' : 'bad'}>
                            {ev.kind === 'pr_merged' ? 'PR merged' : 'CI failure'}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[0.75rem] text-cool">{ev.repoSlug}</td>
                        <td className="py-3.5 px-4 text-ink">{ev.title}</td>
                        <td className="py-3.5 pl-4 font-mono text-[0.75rem] text-muted-foreground">{ev.branch}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-10 text-[0.875rem] text-muted-foreground">
                No CI updates yet. Connect a GitHub webhook to a repository vault above, or click Send test.
              </div>
            )}
          </TabsContent>

          {/* Audit log tab */}
          <TabsContent value="audit">
            {details && details.auditEvents && details.auditEvents.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.8438rem]">
                  <thead>
                    <tr className="border-b border-border/60 text-[0.75rem] font-medium text-muted-foreground">
                      <th className="py-3 pr-4">Action</th>
                      <th className="py-3 px-4">Actor</th>
                      <th className="py-3 px-4">Target</th>
                      <th className="py-3 px-4">Detail</th>
                      <th className="py-3 pl-4 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {details.auditEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-3 pr-4">
                          <Badge variant="default" className="font-mono text-[0.6875rem]">
                            {ev.action}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-ink-2">{ev.actorEmail}</td>
                        <td className="py-3 px-4 font-mono text-[0.75rem] text-ink">{ev.target}</td>
                        <td className="py-3 px-4 text-[0.7812rem] text-muted-foreground">{ev.detail}</td>
                        <td className="py-3 pl-4 text-right font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap">
                          {ev.createdAt ? new Date(ev.createdAt).toLocaleString() : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-10 text-[0.875rem] text-muted-foreground">
                No audit events recorded yet. Team mutations, invites, vault additions, and webhook tests appear here.
              </div>
            )}
          </TabsContent>
        </Tabs>
        </>
      )}
    </div>
  );
}
