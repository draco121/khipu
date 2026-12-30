import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const VALID_STAGES = new Set([
  'storyboard',
  'voiceover',
  'render',
  'qa_gate',
  'awaiting_approval',
  'awaiting_composition',
  'awaiting_manual',
  'ready',
  'published',
  'skipped',
  'failed',
]);

export const VALID_APPROVALS = new Set(['pending', 'approved', 'rejected']);

export function createDefaultState(campaignId = 'launch-30d') {
  return {
    campaignId,
    paused: false,
    updatedAt: new Date().toISOString(),
    tunnelUrl: 'https://canvas.vigill.dev',
    tunnelStatus: 'local_only',
    items: [],
  };
}

function atomicWriteJsonSync(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpName = `.${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  const serialized = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o644 });
  fs.renameSync(tmpPath, filePath);
}

function makeEvent(type, payload = {}) {
  return {
    id: `evt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    ts: new Date().toISOString(),
    type,
    ...payload,
  };
}

function normalizeItem(existing, patch, nowIso) {
  const base = existing || {
    id: patch.id,
    day: 1,
    platform: 'x',
    formatId: 'F-A',
    compositionId: null,
    aspectRatio: '16:9',
    stage: 'storyboard',
    approval: 'pending',
    title: patch.id,
    copy: { caption: '', utmUrl: '', notes: '' },
    storyboardPath: null,
    media: { videoPath: null, stillPaths: [], qaSheetPath: null, audioPath: null },
    qaMetrics: null,
    publishResult: null,
    rejectionReason: null,
    updatedAt: nowIso,
  };

  const merged = {
    ...base,
    ...patch,
    copy: patch.copy ? { ...(base.copy || {}), ...patch.copy } : base.copy,
    media: patch.media ? { ...(base.media || {}), ...patch.media } : base.media,
    qaMetrics:
      patch.qaMetrics === null
        ? null
        : patch.qaMetrics
          ? { ...(base.qaMetrics || {}), ...patch.qaMetrics }
          : base.qaMetrics,
    publishResult:
      patch.publishResult === null
        ? null
        : patch.publishResult
          ? { ...(base.publishResult || {}), ...patch.publishResult }
          : base.publishResult,
    updatedAt: nowIso,
  };

  if (!VALID_STAGES.has(merged.stage)) {
    throw new Error(`Invalid stage: ${merged.stage}`);
  }
  if (!VALID_APPROVALS.has(merged.approval)) {
    throw new Error(`Invalid approval: ${merged.approval}`);
  }
  return merged;
}

export function createCampaignStore({ statePath, eventsPath, marketingRoot }) {
  const resolvedMarketingRoot = path.resolve(marketingRoot);

  let writeChain = Promise.resolve();
  function enqueue(fn) {
    const next = writeChain.then(fn, fn);
    writeChain = next.catch(() => {});
    return next;
  }

  function ensureInitialized() {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    if (!fs.existsSync(statePath)) {
      atomicWriteJsonSync(statePath, createDefaultState());
    }
    fs.mkdirSync(path.dirname(eventsPath), { recursive: true });
    if (!fs.existsSync(eventsPath)) {
      fs.writeFileSync(eventsPath, '', 'utf8');
    }
  }

  ensureInitialized();

  function readState() {
    try {
      const raw = fs.readFileSync(statePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        ...createDefaultState(parsed?.campaignId || 'launch-30d'),
        ...parsed,
        items: Array.isArray(parsed?.items) ? parsed.items : [],
      };
    } catch {
      return createDefaultState();
    }
  }

  function readRecentEvents(limit = 100) {
    try {
      const raw = fs.readFileSync(eventsPath, 'utf8');
      const lines = raw
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const slice = lines.slice(-Math.max(1, limit));
      const events = [];
      for (const line of slice) {
        try {
          events.push(JSON.parse(line));
        } catch {
          // Ignore malformed line if any
        }
      }
      return events;
    } catch {
      return [];
    }
  }

  function appendEvent(evt) {
    fs.mkdirSync(path.dirname(eventsPath), { recursive: true });
    fs.appendFileSync(eventsPath, JSON.stringify(evt) + '\n', 'utf8');
    return evt;
  }

  function resolveInsideMarketing(candidatePath) {
    if (!candidatePath || typeof candidatePath !== 'string') return null;
    if (candidatePath.includes('\0')) return null;

    let abs;
    if (path.isAbsolute(candidatePath)) {
      abs = path.resolve(candidatePath);
    } else {
      const normalized = candidatePath.replace(/^\/+/, '');
      if (normalized.startsWith('marketing/') || normalized === 'marketing') {
        abs = path.resolve(path.dirname(resolvedMarketingRoot), normalized);
      } else {
        abs = path.resolve(resolvedMarketingRoot, normalized);
      }
    }

    const rel = path.relative(resolvedMarketingRoot, abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return null;
    }
    return abs;
  }

  function readStoryboard(itemId) {
    if (!itemId || !/^[a-zA-Z0-9._-]+$/.test(itemId)) {
      return { ok: false, status: 400, error: 'Invalid storyboard id' };
    }

    const state = readState();
    const item = state.items.find((entry) => entry.id === itemId) || null;

    const candidates = [];
    if (item?.storyboardPath) {
      candidates.push(item.storyboardPath);
    }
    candidates.push(path.join(resolvedMarketingRoot, 'campaign', 'storyboards', `${itemId}.json`));

    let jsonPath = null;
    for (const candidate of candidates) {
      const resolved = resolveInsideMarketing(candidate);
      if (resolved && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        jsonPath = resolved;
        break;
      }
    }

    let mdPath = null;
    if (jsonPath && jsonPath.endsWith('.json')) {
      const siblingMd = jsonPath.slice(0, -'.json'.length) + '.md';
      if (fs.existsSync(siblingMd) && fs.statSync(siblingMd).isFile()) {
        mdPath = siblingMd;
      }
    } else {
      const fallbackMd = resolveInsideMarketing(
        path.join(resolvedMarketingRoot, 'campaign', 'storyboards', `${itemId}.md`)
      );
      if (fallbackMd && fs.existsSync(fallbackMd) && fs.statSync(fallbackMd).isFile()) {
        mdPath = fallbackMd;
      }
    }

    if (!jsonPath && !mdPath) {
      return {
        ok: true,
        status: 200,
        storyboard: {
          id: itemId,
          exists: false,
          json: null,
          markdown: null,
          item,
        },
      };
    }

    let json = null;
    if (jsonPath) {
      try {
        json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      } catch {
        json = null;
      }
    }

    const markdown = mdPath ? fs.readFileSync(mdPath, 'utf8') : null;
    return {
      ok: true,
      status: 200,
      storyboard: {
        id: itemId,
        exists: true,
        jsonPath: jsonPath ? path.relative(path.dirname(resolvedMarketingRoot), jsonPath) : null,
        mdPath: mdPath ? path.relative(path.dirname(resolvedMarketingRoot), mdPath) : null,
        json,
        markdown,
        item,
      },
    };
  }

  async function steerCampaign({ action, reason = '' }) {
    return enqueue(() => {
      if (action !== 'pause' && action !== 'resume') {
        const err = new Error('action must be "pause" or "resume"');
        err.status = 400;
        throw err;
      }

      const state = readState();
      const nowIso = new Date().toISOString();
      state.paused = action === 'pause';
      state.updatedAt = nowIso;
      atomicWriteJsonSync(statePath, state);

      const event = appendEvent(
        makeEvent(action === 'pause' ? 'campaign_paused' : 'campaign_resumed', {
          campaignId: state.campaignId,
          paused: state.paused,
          reason: String(reason || '').trim() || undefined,
          message:
            action === 'pause'
              ? `Campaign paused by operator${reason ? `: ${reason}` : ''}`
              : 'Campaign resumed by operator',
        })
      );

      return { state, event };
    });
  }

  async function steerItem(itemId, body = {}) {
    return enqueue(() => {
      const action = body?.action;
      if (!['approve', 'reject', 'skip', 'rerun', 'edit_copy'].includes(action)) {
        const err = new Error('action must be one of approve, reject, skip, rerun, edit_copy');
        err.status = 400;
        throw err;
      }

      const state = readState();
      const idx = state.items.findIndex((entry) => entry.id === itemId);
      if (idx === -1) {
        const err = new Error(`Item not found: ${itemId}`);
        err.status = 404;
        throw err;
      }

      const nowIso = new Date().toISOString();
      const item = { ...state.items[idx] };
      let message = '';

      if (action === 'approve') {
        item.approval = 'approved';
        item.rejectionReason = null;
        if (item.stage !== 'published') {
          item.stage = 'ready';
        }
        message = `Approved ${itemId} (stage -> ${item.stage})`;
      } else if (action === 'reject') {
        const reason = String(body.reason || '').trim();
        if (!reason) {
          const err = new Error('reject requires a non-empty reason');
          err.status = 400;
          throw err;
        }
        item.approval = 'rejected';
        item.rejectionReason = reason;
        if (item.stage === 'ready' || item.stage === 'awaiting_approval' || item.stage === 'qa_gate') {
          item.stage = 'awaiting_approval';
        }
        message = `Rejected ${itemId}: ${reason}`;
      } else if (action === 'skip') {
        item.stage = 'skipped';
        message = `Skipped ${itemId}`;
      } else if (action === 'rerun') {
        const targetStage =
          typeof body.stage === 'string' && VALID_STAGES.has(body.stage) ? body.stage : 'storyboard';
        item.approval = 'pending';
        item.rejectionReason = null;
        item.stage = targetStage;
        message = `Queued re-run for ${itemId} from ${targetStage}`;
      } else if (action === 'edit_copy') {
        const copyPatch = body.copy && typeof body.copy === 'object' ? body.copy : {};
        if (copyPatch.utmUrl !== undefined && String(copyPatch.utmUrl).trim() !== '') {
          let parsed;
          try {
            parsed = new URL(String(copyPatch.utmUrl).trim());
          } catch {
            const err = new Error('copy.utmUrl must be a valid URL');
            err.status = 400;
            throw err;
          }
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            const err = new Error('copy.utmUrl must use http or https');
            err.status = 400;
            throw err;
          }
        }
        item.copy = {
          ...(item.copy || {}),
          ...(copyPatch.caption !== undefined ? { caption: String(copyPatch.caption) } : {}),
          ...(copyPatch.utmUrl !== undefined ? { utmUrl: String(copyPatch.utmUrl).trim() } : {}),
          ...(copyPatch.notes !== undefined ? { notes: String(copyPatch.notes) } : {}),
        };
        message = `Updated copy for ${itemId}`;
      }

      item.updatedAt = nowIso;
      state.items[idx] = item;
      state.updatedAt = nowIso;
      atomicWriteJsonSync(statePath, state);

      const event = appendEvent(
        makeEvent(`item_${action}`, {
          itemId,
          stage: item.stage,
          approval: item.approval,
          reason: item.rejectionReason || undefined,
          message,
        })
      );

      return { state, item, event };
    });
  }

  async function upsert(payload = {}) {
    return enqueue(() => {
      const state = readState();
      const nowIso = new Date().toISOString();

      if (typeof payload.tunnelUrl === 'string') {
        state.tunnelUrl = payload.tunnelUrl;
      }
      if (typeof payload.tunnelStatus === 'string') {
        state.tunnelStatus = payload.tunnelStatus;
      }
      if (typeof payload.paused === 'boolean') {
        state.paused = payload.paused;
      }

      const incomingItems = [];
      if (Array.isArray(payload.items)) {
        incomingItems.push(...payload.items);
      } else if (payload.item && typeof payload.item === 'object') {
        incomingItems.push(payload.item);
      } else if (typeof payload.id === 'string' && payload.id.trim()) {
        incomingItems.push(payload);
      }

      const touchedIds = [];
      for (const patch of incomingItems) {
        if (!patch || typeof patch.id !== 'string' || !patch.id.trim()) {
          const err = new Error('Upserted item requires a non-empty string id');
          err.status = 400;
          throw err;
        }
        const idx = state.items.findIndex((entry) => entry.id === patch.id);
        try {
          if (idx === -1) {
            state.items.push(normalizeItem(null, patch, nowIso));
          } else {
            state.items[idx] = normalizeItem(state.items[idx], patch, nowIso);
          }
        } catch (err) {
          err.status = 400;
          throw err;
        }
        touchedIds.push(patch.id);
      }

      state.updatedAt = nowIso;
      atomicWriteJsonSync(statePath, state);

      const summaryMsg =
        typeof payload.message === 'string' && payload.message.trim()
          ? payload.message.trim()
          : touchedIds.length > 0
            ? `Upserted ${touchedIds.join(', ')}`
            : 'Updated campaign telemetry';

      const event = appendEvent(
        makeEvent(payload.eventType || 'state_upserted', {
          itemIds: touchedIds,
          message: summaryMsg,
        })
      );

      return { state, event };
    });
  }

  return {
    readState,
    readRecentEvents,
    readStoryboard,
    steerCampaign,
    steerItem,
    upsert,
  };
}
