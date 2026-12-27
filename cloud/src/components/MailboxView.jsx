import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Inbox,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  Search,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import { Sheet, SheetContent } from './ui/Sheet.jsx';
import { WorkspaceHeader, WorkspacePage } from './ui/WorkspacePage.jsx';
import { friendlyError } from '../lib/errors.js';
import { fullTimestamp, timeAgo } from '../lib/time.js';

const FOLDERS = [
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'sent', label: 'Outbox & Sent', icon: Send },
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'archive', label: 'Archive', icon: Archive },
  { id: 'trash', label: 'Trash', icon: Trash2 },
];

function deliveryBadgeVariant(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'delivered' || s === 'opened' || s === 'clicked') return 'accent';
  if (s === 'sent' || s === 'received') return 'default';
  if (s === 'delayed' || s === 'skipped') return 'warn';
  if (s === 'bounced' || s === 'complained' || s === 'failed') return 'bad';
  return 'default';
}

function wrapSandboxedEmailHtml(html) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #14151a;
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      line-height: 1.62;
      word-break: break-word;
    }
    body { padding: 16px 18px; }
    a { color: #2563eb; }
    pre, code { font-family: 'JetBrains Mono', ui-monospace, monospace; white-space: pre-wrap; }
    blockquote { margin: 12px 0; padding-left: 12px; border-left: 2px solid #e2e2dd; color: #474b57; }
    table { max-width: 100%; }
  </style>
</head>
<body>${html}</body>
</html>`;
}

function AutoHeightEmailFrame({ title, html }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(320);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    try {
      const doc = el.contentDocument;
      const h = Math.max(doc?.body?.scrollHeight || 0, doc?.documentElement?.scrollHeight || 0);
      if (h > 60) {
        setHeight(Math.min(1800, Math.max(140, h + 16)));
      }
    } catch {
      // ignore cross-origin fallback
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(measure, 80);
    return () => window.clearTimeout(t);
  }, [html, measure]);

  return (
    <iframe
      ref={ref}
      title={title}
      sandbox="allow-same-origin"
      srcDoc={wrapSandboxedEmailHtml(html)}
      onLoad={measure}
      style={{ height: `${height}px` }}
      className="block w-full border-0 rounded-inner bg-card"
    />
  );
}

export default function MailboxView({
  getToken,
  showNotice,
  setErrorMsg,
  onUnreadCountChange,
}) {
  const [folder, setFolder] = useState('inbox');
  const [mailboxFilter, setMailboxFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [messages, setMessages] = useState([]);
  const [counts, setCounts] = useState({
    inbox: 0,
    inboxUnread: 0,
    sent: 0,
    starred: 0,
    archive: 0,
    trash: 0,
  });
  const [mailboxes, setMailboxes] = useState(['hello@vigill.dev', 'support@vigill.dev']);
  const [senders, setSenders] = useState([
    { email: 'hello@vigill.dev', name: 'Vigill', formatted: 'Vigill <hello@vigill.dev>' },
    { email: 'support@vigill.dev', name: 'Vigill Support', formatted: 'Vigill Support <support@vigill.dev>' },
  ]);
  const [mailInfra, setMailInfra] = useState({ resendConfigured: true, webhookConfigured: true });

  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [activeDetail, setActiveDetail] = useState(null);
  const [activeThread, setActiveThread] = useState([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [formatMode, setFormatMode] = useState('html');

  // Inline Reply state
  const [replyFrom, setReplyFrom] = useState('Vigill <hello@vigill.dev>');
  const [replyBody, setReplyBody] = useState('');
  const [replySending, setReplySending] = useState(false);

  // Compose Sheet state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeSenderChoice, setComposeSenderChoice] = useState('Vigill <hello@vigill.dev>');
  const [composeCustomAlias, setComposeCustomAlias] = useState('');
  const [composeCustomName, setComposeCustomName] = useState('Rajeev · Vigill');
  const [composeTo, setComposeTo] = useState('');
  const [composeCc, setComposeCc] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeSending, setComposeSending] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchInput.trim()), 180);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const loadMessages = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoadingList(true);
      try {
        const token = await getToken();
        const qs = new URLSearchParams({
          folder,
          mailbox: mailboxFilter,
          ...(debouncedQuery ? { q: debouncedQuery } : {}),
        });
        const res = await fetch(`/api/v1/mailbox/messages?${qs.toString()}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMsg?.(friendlyError(json, 'Could not load mailbox messages.'));
          return;
        }
        setMessages(json.messages || []);
        if (json.counts) {
          setCounts(json.counts);
          onUnreadCountChange?.(Number(json.counts.inboxUnread || 0));
        }
        if (Array.isArray(json.mailboxes) && json.mailboxes.length > 0) {
          setMailboxes(json.mailboxes);
        }
        if (Array.isArray(json.senders) && json.senders.length > 0) {
          setSenders(json.senders);
        }
        setMailInfra({
          resendConfigured: Boolean(json.resendConfigured),
          webhookConfigured: Boolean(json.webhookConfigured),
        });
      } catch (err) {
        setErrorMsg?.(err?.message || 'Could not load mailbox messages.');
      } finally {
        if (!silent) setLoadingList(false);
      }
    },
    [folder, mailboxFilter, debouncedQuery, getToken, setErrorMsg, onUnreadCountChange]
  );

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  const openMessage = useCallback(
    async (msgId, { markRead = true } = {}) => {
      if (!msgId) return;
      setSelectedId(msgId);
      setLoadingDetail(true);
      try {
        const token = await getToken();
        const res = await fetch(
          `/api/v1/mailbox/messages/${encodeURIComponent(msgId)}${markRead ? '?markRead=1' : ''}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMsg?.(friendlyError(json, 'Could not open message.'));
          return;
        }
        const msg = json.message;
        setActiveDetail(msg);
        setActiveThread(Array.isArray(json.thread) && json.thread.length > 0 ? json.thread : [msg]);

        // Pre-select matching @vigill.dev sender for inline replies
        const matchingSender =
          senders.find((s) => s.email === String(msg.mailbox || '').toLowerCase()) || senders[0];
        if (matchingSender) {
          setReplyFrom(matchingSender.formatted);
        }
        setMessages((prev) => {
          const wasUnread = prev.some((m) => m.id === msgId && !m.isRead);
          if (wasUnread && markRead) {
            setCounts((c) => {
              const nextUnread = Math.max(0, (c.inboxUnread || 0) - 1);
              onUnreadCountChange?.(nextUnread);
              return { ...c, inboxUnread: nextUnread };
            });
          }
          return prev.map((m) => (m.id === msgId && markRead ? { ...m, isRead: true } : m));
        });
      } catch (err) {
        setErrorMsg?.(err?.message || 'Could not open message.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [getToken, senders, setErrorMsg, onUnreadCountChange]
  );

  async function patchMessage(msgId, patch, successText = '') {
    try {
      const token = await getToken();
      const res = await fetch(`/api/v1/mailbox/messages/${encodeURIComponent(msgId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg?.(friendlyError(json, 'Could not update message.'));
        return;
      }
      if (patch.folder && patch.folder !== folder && folder !== 'starred') {
        if (selectedId === msgId) {
          setSelectedId('');
          setActiveDetail(null);
          setActiveThread([]);
        }
      } else if (activeDetail?.id === msgId) {
        setActiveDetail((prev) =>
          prev
            ? {
                ...prev,
                isRead: json.isRead,
                isStarred: json.isStarred,
                folder: json.folder,
              }
            : prev
        );
      }
      if (successText) showNotice?.(successText, 'ok');
      loadMessages({ silent: true });
    } catch (err) {
      setErrorMsg?.(err?.message || 'Could not update message.');
    }
  }

  async function handlePermanentDelete(msgId) {
    try {
      const token = await getToken();
      const res = await fetch(`/api/v1/mailbox/messages/${encodeURIComponent(msgId)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setErrorMsg?.(friendlyError(json, 'Could not delete message.'));
        return;
      }
      if (selectedId === msgId) {
        setSelectedId('');
        setActiveDetail(null);
        setActiveThread([]);
      }
      showNotice?.('Deleted message permanently', 'ok');
      loadMessages({ silent: true });
    } catch (err) {
      setErrorMsg?.(err?.message || 'Could not delete message.');
    }
  }

  async function handleSendInlineReply(e) {
    e.preventDefault();
    if (!activeDetail || !replyBody.trim() || replySending) return;
    const latestMsg = activeThread[activeThread.length - 1] || activeDetail;
    const targetRecipient =
      latestMsg.direction === 'inbound'
        ? latestMsg.replyTo || latestMsg.fromEmail
        : latestMsg.toEmails;
    const baseSub = String(activeDetail.subject || '(no subject)').trim();
    const replySubject = /^re\s*:/i.test(baseSub) ? baseSub : `Re: ${baseSub}`;

    setReplySending(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/mailbox/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          from: replyFrom,
          to: targetRecipient,
          subject: replySubject,
          text: replyBody.trim(),
          inReplyToId: latestMsg.id,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg?.(friendlyError(json, 'Could not send reply.'));
        loadMessages({ silent: true });
        return;
      }
      setReplyBody('');
      showNotice?.(`Sent reply to ${targetRecipient}`, 'ok');
      await Promise.all([
        openMessage(activeDetail.id, { markRead: false }),
        loadMessages({ silent: true }),
      ]);
    } catch (err) {
      setErrorMsg?.(err?.message || 'Could not send reply.');
    } finally {
      setReplySending(false);
    }
  }

  async function handleComposeSubmit(e) {
    e.preventDefault();
    if (composeSending) return;

    let finalFrom = composeSenderChoice;
    if (composeSenderChoice === '__custom__') {
      const cleanAlias = composeCustomAlias.trim().toLowerCase().replace(/@vigill\.dev$/i, '');
      if (!cleanAlias || !/^[a-z0-9._+-]+$/.test(cleanAlias)) {
        setErrorMsg?.('Enter a valid @vigill.dev alias (for example, rajeev or founder).');
        return;
      }
      const cleanName = composeCustomName.trim() || 'Vigill';
      finalFrom = `${cleanName} <${cleanAlias}@vigill.dev>`;
    }

    setComposeSending(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/mailbox/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          from: finalFrom,
          to: composeTo,
          cc: composeCc,
          subject: composeSubject.trim(),
          text: composeBody.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg?.(friendlyError(json, 'Could not send email.'));
        loadMessages({ silent: true });
        return;
      }
      setComposeOpen(false);
      setComposeTo('');
      setComposeCc('');
      setComposeSubject('');
      setComposeBody('');
      showNotice?.(`Sent email from ${json.from}`, 'ok');
      setFolder('sent');
      await loadMessages({ silent: false });
      if (json.id) {
        openMessage(json.id, { markRead: false });
      }
    } catch (err) {
      setErrorMsg?.(err?.message || 'Could not send email.');
    } finally {
      setComposeSending(false);
    }
  }

  const latestThreadMessage = useMemo(
    () => (activeThread.length > 0 ? activeThread[activeThread.length - 1] : activeDetail),
    [activeThread, activeDetail]
  );

  const replyRecipientLabel = useMemo(() => {
    if (!latestThreadMessage) return '';
    return latestThreadMessage.direction === 'inbound'
      ? latestThreadMessage.replyTo || latestThreadMessage.fromEmail
      : latestThreadMessage.toEmails;
  }, [latestThreadMessage]);

  return (
    <WorkspacePage>
      <WorkspaceHeader
        title="Mail"
        badge={
          counts.inboxUnread > 0 ? (
            <Badge variant="accent" className="tabular-nums">
              {counts.inboxUnread} unread
            </Badge>
          ) : (
            <Badge variant="default">vigill.dev</Badge>
          )
        }
        description="Personal @vigill.dev inbox and outbox stored directly in D1 with threaded replies and live delivery status."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                loadMessages();
                if (selectedId) openMessage(selectedId, { markRead: false });
              }}
              disabled={loadingList}
            >
              <RefreshCw size={14} className={loadingList ? 'animate-spin' : ''} aria-hidden="true" />
              <span>Sync</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (mailboxFilter !== 'all') {
                  const matched = senders.find((s) => s.email === mailboxFilter);
                  if (matched) setComposeSenderChoice(matched.formatted);
                }
                setComposeOpen(true);
              }}
            >
              <PenSquare size={14} aria-hidden="true" />
              <span>Compose</span>
            </Button>
          </>
        }
      />

      {!mailInfra.resendConfigured && (
        <section className="rounded-inner border border-border bg-warn-soft px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[0.8125rem]">
          <span className="font-medium text-warn">
            Configure RESEND_API_KEY and RESEND_WEBHOOK_SECRET on vigill-work to enable live outbound sending and inbound body fetching.
          </span>
          <code className="font-mono text-[0.75rem] text-foreground">
            wrangler -c wrangler.work.toml secret put RESEND_API_KEY
          </code>
        </section>
      )}

      {/* Folder Pills + Mailbox Address Filter + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Mail folders"
            className="no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-border/70 bg-surface-low p-1"
          >
            {FOLDERS.map((f) => {
              const Icon = f.icon;
              const active = folder === f.id;
              const badgeVal =
                f.id === 'inbox'
                  ? counts.inboxUnread
                  : f.id === 'sent'
                    ? counts.sent
                    : f.id === 'starred'
                      ? counts.starred
                      : 0;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFolder(f.id);
                    setSelectedId('');
                    setActiveDetail(null);
                    setActiveThread([]);
                  }}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[0.7812rem] font-medium transition-colors duration-150 ease-m3 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-muted-foreground hover:text-foreground hover:bg-surface'
                  }`}
                >
                  <Icon size={13.5} aria-hidden="true" />
                  <span>{f.label}</span>
                  {badgeVal > 0 && (
                    <span className="font-mono text-[0.6875rem] tabular-nums opacity-85">
                      {badgeVal}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Filter by @vigill.dev address"
            className="no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-border/70 bg-surface-low p-1"
          >
            {['all', ...mailboxes].map((addr) => {
              const active = mailboxFilter === addr;
              return (
                <button
                  key={addr}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMailboxFilter(addr)}
                  className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[0.75rem] font-medium transition-colors duration-150 ease-m3 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-muted-foreground hover:text-foreground hover:bg-surface'
                  }`}
                >
                  <span className={addr === 'all' ? '' : 'font-mono'}>
                    {addr === 'all' ? 'All addresses' : addr}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            size={14}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search sender, subject, or body…"
            aria-label="Search mailbox messages"
            className="h-9 rounded-full pl-9 text-[0.8125rem]"
          />
        </div>
      </div>

      {/* Unified Single-Surface Split Webmail Ledger (Zero Nested Cards) */}
      <section className="rounded-card border border-border/70 bg-border/70 overflow-hidden grid grid-cols-1 lg:grid-cols-12 gap-px min-h-[36rem]">
        {/* Left Pane: Message List */}
        <div
          className={`lg:col-span-5 bg-surface-low flex flex-col ${
            selectedId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-4 py-3 border-b border-border/60 flex items-center justify-between text-[0.75rem] text-muted-foreground">
            <span className="font-medium text-foreground">
              {FOLDERS.find((f) => f.id === folder)?.label || 'Messages'}
            </span>
            <span className="font-mono tabular-nums">
              {messages.length} {messages.length === 1 ? 'message' : 'messages'}
            </span>
          </div>

          {loadingList ? (
            <div className="p-4 space-y-2.5" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-16 rounded-control bg-surface animate-pulse" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="p-10 text-center my-auto space-y-2">
              <Mail size={22} className="mx-auto text-muted-foreground" aria-hidden="true" />
              <p className="text-[0.9375rem] font-medium text-foreground">
                {debouncedQuery ? 'No messages match this search' : `No messages in ${folder}`}
              </p>
              <p className="text-[0.8125rem] text-muted-foreground max-w-[36ch] mx-auto">
                {folder === 'inbox'
                  ? 'Inbound emails to *@vigill.dev and Support form submissions arrive here automatically without forwarding.'
                  : folder === 'sent'
                    ? 'Messages you compose or reply to from @vigill.dev appear here with live delivery status.'
                    : 'Messages moved here will stay searchable anytime.'}
              </p>
              {folder === 'sent' && !debouncedQuery && (
                <div className="pt-1">
                  <Button variant="primary" size="sm" onClick={() => setComposeOpen(true)}>
                    <PenSquare size={13} aria-hidden="true" />
                    <span>Compose first email</span>
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <ul
              className="divide-y divide-border/60 overflow-y-auto max-h-[46rem]"
              aria-label="Message list"
            >
              {messages.map((msg) => {
                const selected = selectedId === msg.id;
                const unread = !msg.isRead && msg.direction === 'inbound';
                const partyLabel =
                  msg.direction === 'outbound'
                    ? `To: ${msg.toEmails}`
                    : msg.fromName || msg.fromEmail;

                return (
                  <li key={msg.id}>
                    <div
                      className={`group flex items-start gap-3 px-4 py-3.5 transition-colors ${
                        selected
                          ? 'bg-primary-container/35'
                          : unread
                            ? 'bg-surface/65 hover:bg-surface'
                            : 'hover:bg-surface/50'
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={msg.isStarred ? 'Remove star' : 'Star message'}
                        onClick={() =>
                          patchMessage(msg.id, { isStarred: !msg.isStarred })
                        }
                        className="mt-0.5 shrink-0 text-muted-foreground hover:text-primary cursor-pointer"
                      >
                        <Star
                          size={15}
                          className={msg.isStarred ? 'fill-primary text-primary' : ''}
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => openMessage(msg.id)}
                        className="min-w-0 flex-1 text-left space-y-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 rounded-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 min-w-0">
                            {unread && (
                              <span
                                className="h-2 w-2 rounded-full bg-primary shrink-0"
                                aria-label="Unread"
                              />
                            )}
                            <span
                              className={`truncate text-[0.8438rem] ${
                                unread
                                  ? 'font-semibold text-foreground'
                                  : 'font-medium text-foreground'
                              }`}
                            >
                              {partyLabel}
                            </span>
                          </span>
                          <span className="font-mono text-[0.7188rem] text-muted-foreground whitespace-nowrap tabular-nums">
                            {timeAgo(msg.createdAt)}
                          </span>
                        </div>

                        <div
                          className={`truncate text-[0.8125rem] ${
                            unread ? 'font-medium text-foreground' : 'text-foreground/90'
                          }`}
                        >
                          {msg.subject}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="truncate text-[0.75rem] text-muted-foreground">
                            {msg.snippet || '—'}
                          </span>
                          <span className="inline-flex items-center gap-1.5 shrink-0">
                            {msg.hasAttachments && (
                              <Paperclip
                                size={12}
                                className="text-muted-foreground"
                                aria-label="Has attachments"
                              />
                            )}
                            {msg.direction === 'outbound' ? (
                              <Badge variant={deliveryBadgeVariant(msg.deliveryStatus)}>
                                {msg.deliveryStatus || 'sent'}
                              </Badge>
                            ) : (
                              <span className="font-mono text-[0.6875rem] text-muted-foreground">
                                {msg.mailbox.split('@')[0]}
                              </span>
                            )}
                          </span>
                        </div>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Right Pane: Conversation Thread Reader & Inline Reply */}
        <div
          className={`lg:col-span-7 bg-surface-low flex flex-col ${
            selectedId ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {loadingDetail && !activeDetail ? (
            <div className="p-6 space-y-4" aria-hidden="true">
              <div className="h-8 w-2/3 rounded-control bg-surface animate-pulse" />
              <div className="h-56 rounded-control bg-surface animate-pulse" />
            </div>
          ) : !activeDetail ? (
            <div className="p-10 text-center my-auto space-y-2">
              <MailOpen size={24} className="mx-auto text-muted-foreground" aria-hidden="true" />
              <p className="text-[0.9688rem] font-medium text-foreground">
                Select a conversation to read or reply
              </p>
              <p className="text-[0.8125rem] text-muted-foreground max-w-[42ch] mx-auto">
                Read inbound emails to <span className="font-mono text-foreground">hello@vigill.dev</span> and{' '}
                <span className="font-mono text-foreground">support@vigill.dev</span>, or click Compose to send a new message.
              </p>
            </div>
          ) : (
            <div className="flex flex-col flex-1 divide-y divide-border/60">
              {/* Thread Action Toolbar */}
              <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="lg:hidden"
                    onClick={() => {
                      setSelectedId('');
                      setActiveDetail(null);
                      setActiveThread([]);
                    }}
                  >
                    <ArrowLeft size={14} aria-hidden="true" />
                    <span>Back</span>
                  </Button>
                  <Badge variant="default" className="font-mono">
                    {activeDetail.mailbox}
                  </Badge>
                  {activeThread.length > 1 && (
                    <Badge variant="accent" className="tabular-nums">
                      {activeThread.length} in thread
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div
                    role="group"
                    aria-label="Message view mode"
                    className="inline-flex items-center gap-0.5 rounded-full border border-border/60 bg-surface p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={formatMode === 'html'}
                      onClick={() => setFormatMode('html')}
                      className={`inline-flex h-7 items-center rounded-full px-2.5 text-[0.75rem] font-medium transition-colors cursor-pointer ${
                        formatMode === 'html'
                          ? 'bg-primary-container text-on-primary-container'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Rich
                    </button>
                    <button
                      type="button"
                      aria-pressed={formatMode === 'text'}
                      onClick={() => setFormatMode('text')}
                      className={`inline-flex h-7 items-center rounded-full px-2.5 text-[0.75rem] font-medium transition-colors cursor-pointer ${
                        formatMode === 'text'
                          ? 'bg-primary-container text-on-primary-container'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Plain
                    </button>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      patchMessage(
                        activeDetail.id,
                        { isRead: !activeDetail.isRead },
                        activeDetail.isRead ? 'Marked unread' : 'Marked read'
                      )
                    }
                  >
                    <Mail size={14} aria-hidden="true" />
                    <span>{activeDetail.isRead ? 'Unread' : 'Read'}</span>
                  </Button>

                  {activeDetail.folder !== 'archive' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        patchMessage(activeDetail.id, { folder: 'archive' }, 'Archived conversation')
                      }
                    >
                      <Archive size={14} aria-hidden="true" />
                      <span>Archive</span>
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        patchMessage(activeDetail.id, { folder: 'inbox' }, 'Moved back to Inbox')
                      }
                    >
                      <Inbox size={14} aria-hidden="true" />
                      <span>Move to Inbox</span>
                    </Button>
                  )}

                  {activeDetail.folder !== 'trash' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        patchMessage(activeDetail.id, { folder: 'trash' }, 'Moved to Trash')
                      }
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Trash</span>
                    </Button>
                  ) : (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => handlePermanentDelete(activeDetail.id)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Delete forever</span>
                    </Button>
                  )}
                </div>
              </div>

              {/* Subject Header */}
              <div className="px-5 py-4 space-y-1">
                <h2 className="text-[1.1875rem] font-medium tracking-[-0.02em] text-foreground">
                  {activeDetail.subject}
                </h2>
              </div>

              {/* Chronological Thread Messages */}
              <div className="divide-y divide-border/60 overflow-y-auto max-h-[34rem]">
                {activeThread.map((m) => (
                  <article key={m.id} className="p-5 space-y-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[0.875rem]">
                          <span className="font-semibold text-foreground">
                            {m.fromName || m.fromEmail}
                          </span>
                          <span className="font-mono text-[0.75rem] text-muted-foreground">
                            &lt;{m.fromEmail}&gt;
                          </span>
                          {m.direction === 'outbound' && (
                            <Badge variant={deliveryBadgeVariant(m.deliveryStatus)}>
                              {m.deliveryStatus || 'sent'}
                            </Badge>
                          )}
                        </div>
                        <div className="text-[0.75rem] text-muted-foreground">
                          To <span className="font-mono text-foreground">{m.toEmails}</span>
                          {m.ccEmails ? (
                            <>
                              {' '}
                              · Cc <span className="font-mono text-foreground">{m.ccEmails}</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <span
                        className="font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap tabular-nums"
                        title={fullTimestamp(m.createdAt)}
                      >
                        {fullTimestamp(m.createdAt)}
                      </span>
                    </div>

                    {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {m.attachments.map((att, idx) => (
                          <span
                            key={`${att.id || idx}`}
                            className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-[0.75rem] font-mono text-foreground"
                          >
                            <Paperclip size={12} className="text-muted-foreground" aria-hidden="true" />
                            <span>{att.filename}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {formatMode === 'html' && m.htmlBody ? (
                      <AutoHeightEmailFrame title={`Message ${m.id}`} html={m.htmlBody} />
                    ) : (
                      <pre className="rounded-inner bg-background p-4 font-sans text-[0.875rem] leading-relaxed text-foreground whitespace-pre-wrap break-words overflow-x-auto">
                        {m.textBody || '(empty message body)'}
                      </pre>
                    )}
                  </article>
                ))}
              </div>

              {/* Inline Reply Composer */}
              <form onSubmit={handleSendInlineReply} className="p-5 space-y-3 bg-surface/35 mt-auto">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[0.7812rem]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <Reply size={14} className="text-primary" aria-hidden="true" />
                    <span>Reply to</span>
                    <span className="font-mono text-muted-foreground">{replyRecipientLabel}</span>
                  </span>

                  <div className="flex items-center gap-2">
                    <label htmlFor="reply-from-select" className="text-muted-foreground">
                      From
                    </label>
                    <select
                      id="reply-from-select"
                      value={replyFrom}
                      onChange={(e) => setReplyFrom(e.target.value)}
                      className="h-8 rounded-full border border-border/70 bg-background px-3 text-[0.75rem] font-mono text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {senders.map((s) => (
                        <option key={s.email} value={s.formatted}>
                          {s.formatted}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <Textarea
                  rows={4}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write your reply…"
                  aria-label="Reply message body"
                  className="bg-background text-[0.875rem]"
                />

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={replySending || !replyBody.trim()}
                  >
                    <Send size={13.5} aria-hidden="true" />
                    <span>{replySending ? 'Sending…' : 'Send reply'}</span>
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      </section>

      {/* Outbox Compose Sheet */}
      <Sheet open={composeOpen} onOpenChange={setComposeOpen}>
        <SheetContent
          side="right"
          title="New @vigill.dev Email"
          description="Send directly through Resend and archive automatically in your Outbox."
        >
          <form onSubmit={handleComposeSubmit} className="space-y-4">
            <Field label="From (@vigill.dev)">
              <Select
                value={composeSenderChoice}
                onChange={(e) => setComposeSenderChoice(e.target.value)}
              >
                {senders.map((s) => (
                  <option key={s.email} value={s.formatted}>
                    {s.formatted}
                  </option>
                ))}
                <option value="__custom__">Custom @vigill.dev alias…</option>
              </Select>
            </Field>

            {composeSenderChoice === '__custom__' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Display name">
                  <Input
                    type="text"
                    value={composeCustomName}
                    onChange={(e) => setComposeCustomName(e.target.value)}
                    placeholder="Rajeev · Vigill"
                  />
                </Field>
                <Field label="Alias (@vigill.dev)">
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="text"
                      required
                      value={composeCustomAlias}
                      onChange={(e) => setComposeCustomAlias(e.target.value)}
                      placeholder="rajeev"
                      className="font-mono"
                    />
                    <span className="font-mono text-[0.7812rem] text-muted-foreground shrink-0">
                      @vigill.dev
                    </span>
                  </div>
                </Field>
              </div>
            )}

            <Field label="To">
              <Input
                type="text"
                required
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder="recipient@example.com"
                className="font-mono text-[0.8125rem]"
              />
            </Field>

            <Field label="Cc (optional)">
              <Input
                type="text"
                value={composeCc}
                onChange={(e) => setComposeCc(e.target.value)}
                placeholder="teammate@example.com"
                className="font-mono text-[0.8125rem]"
              />
            </Field>

            <Field label="Subject">
              <Input
                type="text"
                required
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Quick follow-up from Vigill"
              />
            </Field>

            <Field label="Message">
              <Textarea
                rows={9}
                required
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                placeholder="Hi there,"
              />
            </Field>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setComposeOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={
                  composeSending ||
                  !composeTo.trim() ||
                  !composeSubject.trim() ||
                  !composeBody.trim()
                }
              >
                <Send size={14} aria-hidden="true" />
                <span>{composeSending ? 'Sending…' : 'Send email'}</span>
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </WorkspacePage>
  );
}
