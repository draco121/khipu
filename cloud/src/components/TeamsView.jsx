import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  KeyRound,
  LogIn,
  Plus,
  ShieldCheck,
  ShieldOff,
  Users,
  Webhook,
} from 'lucide-react';
import { EmptyTeamsVector } from './Vectors.jsx';

export default function TeamsView({
  user,
  ensureSignedIn,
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
  const [memberEd25519, setMemberEd25519] = useState('');
  const [memberX25519, setMemberX25519] = useState('');
  const [memberFp, setMemberFp] = useState('');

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
        throw new Error(payload.message || payload.error || 'Team API request failed.');
      }
      return payload;
    },
    [user, ensureSignedIn]
  );

  const loadOrgs = useCallback(async () => {
    if (!user) {
      setOrgs([]);
      setSelectedOrgId('');
      setDetails(null);
      return;
    }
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
      onError(err instanceof Error ? err.message : 'Could not load organizations.');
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
        onError(err instanceof Error ? err.message : 'Could not load organization details.');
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
    if (selectedOrgId) {
      loadDetails(selectedOrgId);
    }
  }, [selectedOrgId, loadDetails]);

  async function handleCreateOrg(e) {
    e.preventDefault();
    onError(null);
    const trimmed = orgName.trim();
    if (!trimmed) {
      onError('Enter an organization name.');
      return;
    }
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
      onNotice(`Created organization "${created.name}".`, 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create organization.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e) {
    e.preventDefault();
    onError(null);
    if (!selectedOrgId) return;
    setBusy(true);
    try {
      await authedFetch(`/api/v1/orgs/${encodeURIComponent(selectedOrgId)}/members`, {
        method: 'POST',
        body: JSON.stringify({
          email: memberEmail.trim(),
          displayName: memberName.trim(),
          role: memberRole,
          ed25519PubkeyHex: memberEd25519.trim().toLowerCase(),
          x25519PubkeyHex: memberX25519.trim().toLowerCase(),
          keyFingerprint: memberFp.trim().toLowerCase(),
        }),
      });
      setMemberEmail('');
      setMemberName('');
      setMemberEd25519('');
      setMemberX25519('');
      setMemberFp('');
      setShowMemberForm(false);
      await loadDetails(selectedOrgId);
      onNotice('Added teammate public keys to the organization keyring.', 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not add team member.');
    } finally {
      setBusy(false);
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
          ? `Revoked "${member.email}" from future team envelopes.`
          : `Restored "${member.email}" to active team keyring.`,
        nextStatus === 'revoked' ? 'warn' : 'ok'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update member status.');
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
      onNotice(`Created shared vault for ${created.repoSlug}. Save the webhook secret below.`, 'ok');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create repository vault.');
    } finally {
      setBusy(false);
    }
  }

  const canManage = details?.myRole === 'owner' || details?.myRole === 'admin';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Team vaults and CI webhooks</h1>
          <p>
            Share verified Plane 1 and Plane 2 repository memory across teammates using X25519
            envelope encryption while keeping local workstreams private.
          </p>
        </div>
        {user && (
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setShowOrgForm((prev) => !prev)}
          >
            <Plus size={15} strokeWidth={1.7} aria-hidden="true" />
            <span>{showOrgForm ? 'Close org form' : 'New organization'}</span>
          </button>
        )}
      </div>

      {!user ? (
        <section className="surface">
          <div className="empty-state">
            <EmptyTeamsVector />
            <h2>Sign in to manage team vaults</h2>
            <p>
              Create organizations, enroll teammate Ed25519 and X25519 public keys, and connect
              GitHub webhooks to extract merged PR decisions and CI failure dead-ends.
            </p>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => ensureSignedIn()}
            >
              <LogIn size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Sign in with Google</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {showOrgForm && (
            <section className="surface" style={{ marginBottom: 'var(--space-5)' }}>
              <form className="form-panel" onSubmit={handleCreateOrg}>
                <div className="form-grid">
                  <label className="field-label">
                    <span>Organization name</span>
                    <input
                      type="text"
                      maxLength={64}
                      placeholder="Acme Platform"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                    />
                  </label>
                </div>
                <div className="row-actions">
                  <button type="submit" className="btn btn--primary" disabled={busy}>
                    Create organization
                  </button>
                  <button type="button" className="btn" onClick={() => setShowOrgForm(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            </section>
          )}

          {loadingOrgs ? (
            <section className="surface" aria-busy="true">
              <div className="skeleton-row">
                <div className="skeleton-bar" />
                <div className="skeleton-bar" />
                <div className="skeleton-bar" />
                <div className="skeleton-bar" />
                <div className="skeleton-bar" />
              </div>
            </section>
          ) : orgs.length === 0 ? (
            <section className="surface">
              <div className="empty-state">
                <EmptyTeamsVector />
                <h2>No team organizations yet</h2>
                <p>
                  Create your first organization to share X25519-encrypted repository memory across
                  engineering teammates and attach GitHub CI webhooks.
                </p>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setShowOrgForm(true)}
                >
                  <Plus size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span>Create organization</span>
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className="surface">
                <div className="toolbar">
                  <div className="toolbar-group">
                    <Users size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
                    <select
                      aria-label="Select organization"
                      value={selectedOrgId}
                      onChange={(e) => {
                        setSelectedOrgId(e.target.value);
                        setFreshVaultSecret(null);
                      }}
                    >
                      {orgs.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.myRole})
                        </option>
                      ))}
                    </select>
                    {details?.myRole && (
                      <span className="chip chip--amber">{details.myRole}</span>
                    )}
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => setShowMemberForm((prev) => !prev)}
                    >
                      <Plus size={13} strokeWidth={1.7} aria-hidden="true" />
                      <span>{showMemberForm ? 'Close invite form' : 'Enroll teammate keys'}</span>
                    </button>
                  )}
                </div>

                {showMemberForm && canManage && (
                  <form className="form-panel" onSubmit={handleAddMember}>
                    <div className="form-grid">
                      <label className="field-label">
                        <span>Teammate email</span>
                        <input
                          type="text"
                          placeholder="bob@acme.dev"
                          value={memberEmail}
                          onChange={(e) => setMemberEmail(e.target.value)}
                        />
                      </label>
                      <label className="field-label">
                        <span>Display name</span>
                        <input
                          type="text"
                          placeholder="Bob"
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                        />
                      </label>
                      <label className="field-label">
                        <span>Role</span>
                        <select value={memberRole} onChange={(e) => setMemberRole(e.target.value)}>
                          <option value="member">Member</option>
                          <option value="admin">Admin</option>
                        </select>
                      </label>
                      <label className="field-label">
                        <span>Key fingerprint (16 hex)</span>
                        <input
                          type="text"
                          maxLength={16}
                          placeholder="From khipu team identity"
                          value={memberFp}
                          onChange={(e) => setMemberFp(e.target.value)}
                        />
                      </label>
                      <label className="field-label">
                        <span>Ed25519 public key (64 hex)</span>
                        <input
                          type="text"
                          maxLength={64}
                          placeholder="64 lowercase hex chars"
                          value={memberEd25519}
                          onChange={(e) => setMemberEd25519(e.target.value)}
                        />
                      </label>
                      <label className="field-label">
                        <span>X25519 public key (64 hex)</span>
                        <input
                          type="text"
                          maxLength={64}
                          placeholder="64 lowercase hex chars"
                          value={memberX25519}
                          onChange={(e) => setMemberX25519(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="row-actions">
                      <button type="submit" className="btn btn--primary" disabled={busy}>
                        Save member to keyring
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setShowMemberForm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {loadingDetails || !details ? (
                  <div className="skeleton-row">
                    <div className="skeleton-bar" />
                    <div className="skeleton-bar" />
                    <div className="skeleton-bar" />
                    <div className="skeleton-bar" />
                    <div className="skeleton-bar" />
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Member</th>
                          <th>Role</th>
                          <th>Key fingerprint</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.members.map((m) => {
                          const isActive = m.status === 'active';
                          return (
                            <tr key={m.id}>
                              <td>
                                <strong>{m.displayName}</strong>{' '}
                                <span className="muted">({m.email})</span>
                              </td>
                              <td>
                                <span className="chip chip--cool">{m.role}</span>
                              </td>
                              <td className="measured-sm cool">
                                <span className="cell-inline">
                                  <KeyRound size={13} strokeWidth={1.6} aria-hidden="true" />
                                  <span>{m.keyFingerprint || 'Pending CLI key'}</span>
                                </span>
                              </td>
                              <td>
                                <span className={`chip ${isActive ? 'chip--ok' : 'chip--bad'}`}>
                                  {isActive ? 'Active' : 'Revoked'}
                                </span>
                              </td>
                              <td>
                                {canManage && m.role !== 'owner' ? (
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    onClick={() => handleToggleMember(m)}
                                  >
                                    {isActive ? (
                                      <>
                                        <ShieldOff size={13} strokeWidth={1.7} aria-hidden="true" />
                                        <span>Revoke</span>
                                      </>
                                    ) : (
                                      <>
                                        <ShieldCheck size={13} strokeWidth={1.7} aria-hidden="true" />
                                        <span>Restore</span>
                                      </>
                                    )}
                                  </button>
                                ) : (
                                  <span className="measured-sm muted">Protected</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="surface" aria-label="Shared repository vaults">
                <div className="toolbar">
                  <div className="toolbar-group">
                    <FolderGit2 size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
                    <strong>Shared repository vaults &amp; GitHub CI webhook</strong>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => setShowVaultForm((prev) => !prev)}
                    >
                      <Plus size={13} strokeWidth={1.7} aria-hidden="true" />
                      <span>{showVaultForm ? 'Close vault form' : 'Add repository vault'}</span>
                    </button>
                  )}
                </div>

                {showVaultForm && canManage && (
                  <form className="form-panel" onSubmit={handleCreateVault}>
                    <div className="form-grid">
                      <label className="field-label">
                        <span>Repository slug (owner/repo)</span>
                        <input
                          type="text"
                          placeholder="acme/payments-api"
                          value={repoSlug}
                          onChange={(e) => setRepoSlug(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="row-actions">
                      <button type="submit" className="btn btn--primary" disabled={busy}>
                        Create vault
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setShowVaultForm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {freshVaultSecret && (
                  <div className="form-panel">
                    <div className="cell-inline amber">
                      <Webhook size={15} strokeWidth={1.7} aria-hidden="true" />
                      <strong>
                        GitHub webhook configured for {freshVaultSecret.repoSlug} (save this HMAC
                        secret once)
                      </strong>
                    </div>
                    <div className="cmd-list">
                      <div className="cmd-line">
                        <div className="cmd-text">
                          <span className="cmd-comment">Payload URL (application/json)</span>
                          <code className="cmd-code">{freshVaultSecret.webhookUrl}</code>
                        </div>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => onCopy('wh-url', freshVaultSecret.webhookUrl)}
                        >
                          {copiedId === 'wh-url' ? (
                            <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                          ) : (
                            <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                          )}
                          <span>{copiedId === 'wh-url' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="cmd-line">
                        <div className="cmd-text">
                          <span className="cmd-comment">X-Hub-Signature-256 Secret</span>
                          <code className="cmd-code">{freshVaultSecret.webhookSecret}</code>
                        </div>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => onCopy('wh-sec', freshVaultSecret.webhookSecret)}
                        >
                          {copiedId === 'wh-sec' ? (
                            <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                          ) : (
                            <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                          )}
                          <span>{copiedId === 'wh-sec' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {details && details.vaults.length > 0 ? (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Repository</th>
                          <th>Vault ID</th>
                          <th>Team envelopes</th>
                          <th>GitHub webhook URL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.vaults.map((v) => (
                          <tr key={v.id}>
                            <td className="measured">
                              <span className="cell-inline">
                                <GitBranch size={14} strokeWidth={1.7} className="amber" aria-hidden="true" />
                                <span>{v.repoSlug}</span>
                              </span>
                            </td>
                            <td className="measured-sm cool">{v.id}</td>
                            <td className="measured">{v.bundleCount}</td>
                            <td>
                              <button
                                type="button"
                                className="btn btn--sm"
                                onClick={() => onCopy(`wh-${v.id}`, v.webhookUrl)}
                              >
                                {copiedId === `wh-${v.id}` ? (
                                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                                ) : (
                                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                                )}
                                <span>
                                  {copiedId === `wh-${v.id}` ? 'URL copied' : 'Copy webhook URL'}
                                </span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-state">
                    <p>
                      No repository vaults created yet. Add a repository slug above to generate an
                      X25519 team vault and GitHub webhook endpoint.
                    </p>
                  </div>
                )}
              </section>

              <section className="surface" aria-label="CI memory events">
                <div className="toolbar">
                  <div className="toolbar-group">
                    <GitPullRequest size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
                    <strong>GitHub CI memory stream (merged PRs &amp; CI dead-ends)</strong>
                  </div>
                  <span className="measured-sm muted">
                    {details?.ciEvents?.length || 0} recent signals
                  </span>
                </div>
                {details && details.ciEvents.length > 0 ? (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Kind</th>
                          <th>Repository</th>
                          <th>Title</th>
                          <th>Branch</th>
                          <th>Author</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.ciEvents.map((ev) => (
                          <tr key={ev.id}>
                            <td>
                              <span
                                className={`chip ${ev.kind === 'pr_merged' ? 'chip--ok' : 'chip--bad'}`}
                              >
                                {ev.kind === 'pr_merged' ? (
                                  <>
                                    <GitPullRequest size={12} strokeWidth={1.8} aria-hidden="true" />
                                    <span>PR merged</span>
                                  </>
                                ) : (
                                  <>
                                    <AlertTriangle size={12} strokeWidth={1.8} aria-hidden="true" />
                                    <span>CI dead-end</span>
                                  </>
                                )}
                              </span>
                            </td>
                            <td className="measured-sm cool">{ev.repoSlug}</td>
                            <td>{ev.title}</td>
                            <td className="measured-sm muted">{ev.branch}</td>
                            <td className="measured-sm muted">{ev.author}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-state">
                    <p>
                      Connect a vault webhook URL in GitHub repository settings (events: Pull
                      requests, Workflow runs, Check runs) to stream merged decisions and failure
                      dead-ends here.
                    </p>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}
