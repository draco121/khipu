import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  GitBranch,
  KeyRound,
  Lock,
  Plus,
  Send,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { DropdownSelect } from './ui/DropdownSelect.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { friendlyError } from '../lib/errors.js';
import { getEntitlements } from '../lib/entitlements.js';
import { fullTimestamp, timeAgo } from '../lib/time.js';

function parseIdentity(text) {
  const fp = text.match(/fingerprint:\s*([0-9a-f]{16})/i);
  const ed = text.match(/ed25519[^:]*:\s*([0-9a-f]{64})/i);
  const x = text.match(/x25519[^:]*:\s*([0-9a-f]{64})/i);
  if (!fp || !ed || !x) return null;
  return { fp: fp[1].toLowerCase(), ed: ed[1].toLowerCase(), x: x[1].toLowerCase() };
}

function initialsFor(name, email) {
  const src = String(name || email || '?').trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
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
  const [confirmDeleteVaultId, setConfirmDeleteVaultId] = useState(null);
  const [deletingVaultId, setDeletingVaultId] = useState(null);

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

  async function handleDeleteVault(vault) {
    if (!selectedOrgId) return;
    onError(null);
    setDeletingVaultId(vault.id);
    try {
      await authedFetch(
        `/api/v1/orgs/${encodeURIComponent(selectedOrgId)}/vaults/${encodeURIComponent(vault.id)}`,
        { method: 'DELETE' }
      );
      setConfirmDeleteVaultId(null);
      await loadDetails(selectedOrgId);
      onNotice(`Deleted vault ${vault.repoSlug}.`, 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete vault.');
    } finally {
      setDeletingVaultId(null);
    }
  }

  const ent = getEntitlements(account);
  const teamUnlocked = ent.teams;
  const canManage = teamUnlocked && (details?.myRole === 'owner' || details?.myRole === 'admin');

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Teams</h1>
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
            <DropdownSelect
              align="end"
              ariaLabel="Select team"
              value={selectedOrgId}
              onChange={(val) => {
                setSelectedOrgId(val);
                setFreshVaultSecret(null);
              }}
              options={orgs.map((o) => ({ value: o.id, label: o.name }))}
              triggerClassName="min-w-[10.5rem]"
            />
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
      </header>

      {teamUnlocked && showOrgForm && (
        <form
          onSubmit={handleCreateOrg}
          className="rounded-inner border border-border/70 bg-surface-low p-4 flex flex-wrap items-end gap-3 animate-swap-in motion-reduce:animate-none"
        >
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
        <div className="rounded-card border border-border/70 bg-surface-low p-6 sm:p-8 space-y-5">
          <Badge variant="accent">
            <Lock size={11} aria-hidden="true" />
            <span>Locked · Team plan</span>
          </Badge>
          <div className="space-y-2">
            <h2 className="text-[1.25rem] font-medium text-foreground">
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
          <div className="rounded-card border border-border/70 bg-surface-low p-6 sm:p-8 space-y-4">
            <h2 className="text-[1.125rem] font-medium text-foreground">No teams yet</h2>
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
            <div className="rounded-inner border border-border/70 bg-primary-container/50 px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-2.5 text-[0.8125rem] text-foreground max-w-[62ch]">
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
              <TabsTrigger value="vaults" className="tabular-nums">
                Vaults ({details?.vaults?.length || 0})
              </TabsTrigger>
              <TabsTrigger value="members" className="tabular-nums">
                Members ({details?.members?.length || 0})
              </TabsTrigger>
              <TabsTrigger value="signals" className="tabular-nums">
                CI signals ({details?.ciEvents?.length || 0})
              </TabsTrigger>
              <TabsTrigger value="audit" className="tabular-nums">
                Audit log ({details?.auditEvents?.length || 0})
              </TabsTrigger>
            </TabsList>

            {/* Vaults tab */}
            <TabsContent value="vaults" className="space-y-4">
              {canManage && (
                <div className="flex flex-wrap items-center justify-between gap-3">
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
                <form
                  onSubmit={handleCreateVault}
                  className="rounded-inner border border-border/70 bg-surface-low p-4 flex flex-wrap items-end gap-3 animate-swap-in motion-reduce:animate-none"
                >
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
                <div className="rounded-inner border border-primary/30 bg-primary-container/40 px-4 py-4 space-y-3 animate-swap-in motion-reduce:animate-none">
                  <div>
                    <div className="text-[0.8438rem] font-medium text-foreground">
                      Add this webhook to {freshVaultSecret.repoSlug} on GitHub
                    </div>
                    <p className="mt-1 text-[0.75rem] text-muted-foreground">
                      Repository settings, then Webhooks. The secret is shown only once.
                    </p>
                  </div>
                  <dl className="space-y-2">
                    {[
                      ['wh-url', 'Payload URL', freshVaultSecret.webhookUrl, 'text-foreground'],
                      ['wh-sec', 'Secret', freshVaultSecret.webhookSecret, 'text-primary'],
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
                <div className="rounded-inner border border-border/70 bg-surface-low px-5 py-8 text-[0.875rem] text-muted-foreground">
                  No repository vaults yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {details.vaults.map((v) => (
                    <article
                      key={v.id}
                      className="rounded-inner border border-border/70 bg-surface-low p-4 flex flex-col justify-between gap-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 font-mono text-[0.875rem] font-medium text-foreground min-w-0">
                          <GitBranch size={15} strokeWidth={2} className="text-primary shrink-0" aria-hidden="true" />
                          <span className="truncate">{v.repoSlug}</span>
                        </span>
                        <Badge variant="default" className="font-mono text-[0.7188rem] tabular-nums shrink-0">
                          {v.bundleCount} {v.bundleCount === 1 ? 'bundle' : 'bundles'}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border/50">
                        {confirmDeleteVaultId === v.id ? (
                          <>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={deletingVaultId === v.id}
                              onClick={() => handleDeleteVault(v)}
                            >
                              {deletingVaultId === v.id ? 'Deleting...' : 'Delete vault'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={deletingVaultId === v.id}
                              onClick={() => setConfirmDeleteVaultId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            {canManage && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={testingVaultId === v.id}
                                onClick={() => handleTestWebhook(v)}
                              >
                                <Send size={13} aria-hidden="true" />
                                <span>{testingVaultId === v.id ? 'Recording...' : 'Record test event'}</span>
                              </Button>
                            )}
                            <Button variant="secondary" size="sm" onClick={() => onCopy(`wh-${v.id}`, v.webhookUrl)}>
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
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Delete vault ${v.repoSlug}`}
                                onClick={() => setConfirmDeleteVaultId(v.id)}
                                className="ml-auto h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive-soft"
                              >
                                <Trash2 size={13} aria-hidden="true" />
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* Members tab */}
            <TabsContent value="members" className="space-y-4">
              {canManage && (
                <div className="flex flex-wrap items-center justify-between gap-3">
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
                <form
                  onSubmit={handleAddMember}
                  className="rounded-inner border border-border/70 bg-surface-low p-5 space-y-4 animate-swap-in motion-reduce:animate-none"
                >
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
                      className="text-[0.7812rem] font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
                    >
                      {showKeyFields
                        ? 'Hide public key fields'
                        : 'Advanced: paste teammate public keys now (optional)'}
                    </button>

                    {showKeyFields ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label htmlFor="team-member-identity" className="text-[0.75rem] font-medium text-foreground">
                            Teammate identity
                          </label>
                          <span className="inline-flex items-center gap-2 text-[0.75rem] text-muted-foreground">
                            <span>Ask them to run</span>
                            <button
                              type="button"
                              onClick={() => onCopy('team-identity', 'vigill team identity')}
                              className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface px-2.5 py-1 font-mono text-[0.7188rem] text-foreground hover:bg-surface-high cursor-pointer"
                            >
                              <span>vigill team identity</span>
                              {copiedId === 'team-identity' ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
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
                        <div className={`text-[0.75rem] ${parsedIdentity ? 'text-ok' : 'text-muted-foreground'}`}>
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
                <ul className="space-y-2.5" aria-label="Team members">
                  {details.members.map((m) => {
                    const isActive = m.status === 'active';
                    return (
                      <li
                        key={m.id}
                        className="rounded-inner border border-border/70 bg-surface-low px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            aria-hidden="true"
                            className="h-9 w-9 rounded-full bg-primary-container text-on-primary-container font-medium text-[0.8125rem] flex items-center justify-center shrink-0"
                          >
                            {initialsFor(m.displayName, m.email)}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[0.875rem] font-medium text-foreground truncate">
                              {m.displayName}
                            </div>
                            <div className="text-[0.7812rem] text-muted-foreground truncate">
                              {m.email}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="text-[0.7812rem] text-muted-foreground capitalize">
                            {m.role}
                          </span>
                          <Badge variant={isActive ? 'ok' : m.status === 'pending_keys' ? 'accent' : 'bad'}>
                            {isActive ? 'Active' : m.status === 'pending_keys' ? 'Pending key' : 'Revoked'}
                          </Badge>
                          <span className="inline-flex items-center gap-1.5 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
                            <KeyRound size={11} strokeWidth={1.75} aria-hidden="true" />
                            <span>{m.keyFingerprint ? m.keyFingerprint : 'Pending'}</span>
                          </span>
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
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>

            {/* CI signals tab */}
            <TabsContent value="signals">
              {details && details.ciEvents.length > 0 ? (
                <ul className="space-y-2.5" aria-label="CI signals">
                  {details.ciEvents.map((ev) => (
                    <li
                      key={ev.id}
                      className="rounded-inner border border-border/70 bg-surface-low px-4 sm:px-5 py-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Badge variant={ev.kind === 'pr_merged' ? 'ok' : 'bad'}>
                          {ev.kind === 'pr_merged' ? 'PR merged' : 'CI failure'}
                        </Badge>
                        <span className="text-[0.875rem] font-medium text-foreground">
                          {ev.title}
                        </span>
                      </div>
                      <div className="font-mono text-[0.75rem] text-muted-foreground">
                        <span className="text-primary">{ev.repoSlug}</span>
                        <span className="mx-1.5">·</span>
                        <span>{ev.branch}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="rounded-inner border border-border/70 bg-surface-low px-5 py-8 text-[0.875rem] text-muted-foreground">
                  No CI updates yet. Connect a GitHub webhook to a repository vault above, or click Record test event.
                </div>
              )}
            </TabsContent>

            {/* Audit log tab */}
            <TabsContent value="audit">
              {details && details.auditEvents && details.auditEvents.length > 0 ? (
                <ul className="space-y-2" aria-label="Team audit log">
                  {details.auditEvents.map((ev) => (
                    <li
                      key={ev.id}
                      className="rounded-inner border border-border/70 bg-surface-low px-4 sm:px-5 py-3 flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="default" className="font-mono text-[0.6875rem]">
                            {ev.action}
                          </Badge>
                          <span className="font-mono text-[0.8125rem] font-medium text-foreground break-all">
                            {ev.target}
                          </span>
                        </div>
                        {ev.detail && (
                          <p className="text-[0.8125rem] text-muted-foreground">
                            {ev.detail}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col sm:items-end gap-0.5 text-[0.75rem] text-muted-foreground shrink-0">
                        <span>{ev.actorEmail}</span>
                        {ev.createdAt && (
                          <span
                            className="inline-flex items-center gap-1 font-mono text-[0.7188rem] whitespace-nowrap tabular-nums"
                            title={fullTimestamp(ev.createdAt)}
                          >
                            <Clock size={11} aria-hidden="true" />
                            <span>{timeAgo(ev.createdAt)}</span>
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="rounded-inner border border-border/70 bg-surface-low px-5 py-8 text-[0.875rem] text-muted-foreground">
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
