'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const vscode = require('vscode');

const SUPPORTED_LANGUAGES = [
  'rust',
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
  'python',
  'go',
  'java',
  'c',
  'cpp',
  'ruby',
];

function getConfig() {
  const cfg = vscode.workspace.getConfiguration('vigill');
  const port = Number(cfg.get('bridgePort', 7420)) || 7420;
  const customStore = String(cfg.get('storeDir', '') || '').trim();
  const storeDir = customStore || process.env.VIGILL_HOME || path.join(os.homedir(), '.vigill');
  const enableCodeLens = Boolean(cfg.get('enableCodeLens', true));
  return { port, storeDir, enableCodeLens };
}

function readBridgeToken(storeDir) {
  try {
    const raw = fs.readFileSync(path.join(storeDir, 'bridge_token'), 'utf8').trim();
    return raw || null;
  } catch {
    return null;
  }
}

async function bridgeRequest(endpoint, options = {}) {
  const { port, storeDir } = getConfig();
  const token = readBridgeToken(storeDir);
  if (!token) {
    throw new Error('Bridge token missing. Start `vigill ui` or `vigill watch` first.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.message || `HTTP ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function relativeWorkspacePath(doc) {
  if (!doc || !doc.uri || doc.uri.scheme !== 'file') return null;
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  if (!folder) return null;
  return path.relative(folder.uri.fsPath, doc.uri.fsPath).replace(/\\/g, '/');
}

function findSymbolLine(doc, symbolName) {
  if (!symbolName) return 0;
  const needle = String(symbolName).split('::').pop().split('.').pop().trim();
  if (!needle) return 0;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declRe = new RegExp(`\\b(fn|def|func|class|struct|enum|trait|interface|type|const|let|var|export|function)\\s+${escaped}\\b|\\b${escaped}\\s*\\(`);
  const lines = Math.min(doc.lineCount, 4000);
  for (let i = 0; i < lines; i += 1) {
    const text = doc.lineAt(i).text;
    if (declRe.test(text)) return i;
  }
  return 0;
}

class VigillCodeLensProvider {
  constructor() {
    this._onDidChange = new vscode.EventEmitter();
    this.onDidChangeCodeLenses = this._onDidChange.event;
  }

  refresh() {
    this._onDidChange.fire();
  }

  async provideCodeLenses(doc) {
    if (!getConfig().enableCodeLens) return [];
    const rel = relativeWorkspacePath(doc);
    if (!rel) return [];
    let data;
    try {
      data = await bridgeRequest(`/local/v1/anchors?file=${encodeURIComponent(rel)}`);
    } catch {
      return [];
    }
    const anchors = Array.isArray(data?.anchors) ? data.anchors : [];
    if (anchors.length === 0) return [];

    const bySymbol = new Map();
    for (const a of anchors) {
      const key = a.symbolName || '';
      if (!bySymbol.has(key)) bySymbol.set(key, []);
      bySymbol.get(key).push(a);
    }

    const lenses = [];
    for (const [symbol, list] of bySymbol.entries()) {
      const line = findSymbolLine(doc, symbol);
      const range = new vscode.Range(line, 0, line, 0);
      const drifted = list.some((x) => x.drift === 'drifted_amber');
      const orphaned = list.some((x) => x.drift === 'orphaned_red');
      const deadEnds = list.filter((x) => x.kind === 'dead_end').length;
      const status = orphaned
        ? 'AST orphaned'
        : drifted
          ? 'AST drifted — click to inspect'
          : 'AST green';
      const summary =
        deadEnds > 0
          ? `◈ Vigill: ${list.length} mem (${deadEnds} dead-end) · ${status}`
          : `◈ Vigill: ${list.length} mem · ${status}`;
      lenses.push(
        new vscode.CodeLens(range, {
          title: summary,
          command: 'vigill.inspectMemory',
          arguments: [list[0].shortId],
        })
      );
    }
    return lenses;
  }
}

class VigillTreeItem extends vscode.TreeItem {
  constructor(label, collapsibleState, opts = {}) {
    super(label, collapsibleState);
    this.description = opts.description || '';
    this.tooltip = opts.tooltip || label;
    if (opts.icon) this.iconPath = new vscode.ThemeIcon(opts.icon);
    if (opts.command) this.command = opts.command;
    this.children = opts.children || [];
  }
}

class VigillTreeProvider {
  constructor() {
    this._onDidChange = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChange.event;
    this.cachedOverview = null;
  }

  refresh(overview = null) {
    if (overview) this.cachedOverview = overview;
    this._onDidChange.fire();
  }

  getTreeItem(el) {
    return el;
  }

  async getChildren(el) {
    if (el) return el.children || [];
    let overview = this.cachedOverview;
    if (!overview) {
      try {
        overview = await bridgeRequest('/local/v1/overview');
        this.cachedOverview = overview;
      } catch {
        return [
          new VigillTreeItem('Local bridge offline', vscode.TreeItemCollapsibleState.None, {
            description: 'Run `vigill ui` or `vigill watch`',
            icon: 'circle-slash',
          }),
        ];
      }
    }

    const groups = [];
    const ws = overview?.brief?.latest_workstream;
    const wsChildren = [];
    if (ws) {
      wsChildren.push(
        new VigillTreeItem(ws.objective || 'Active workstream', vscode.TreeItemCollapsibleState.None, {
          description: `${(ws.done_steps || []).length} done / ${(ws.pending_steps || []).length} pending`,
          icon: 'target',
          command: { command: 'vigill.inspectMemory', title: 'Inspect', arguments: [ws.id] },
        })
      );
      for (const step of (ws.pending_steps || []).slice(0, 6)) {
        wsChildren.push(
          new VigillTreeItem(step, vscode.TreeItemCollapsibleState.None, { icon: 'circle-outline' })
        );
      }
    } else {
      wsChildren.push(
        new VigillTreeItem('No active checkpoint', vscode.TreeItemCollapsibleState.None, { icon: 'dash' })
      );
    }
    groups.push(
      new VigillTreeItem('Active Workstream', vscode.TreeItemCollapsibleState.Expanded, {
        description: overview.branch || '',
        icon: 'git-branch',
        children: wsChildren,
      })
    );

    const activeDoc = vscode.window.activeTextEditor?.document;
    const rel = relativeWorkspacePath(activeDoc);
    const fileChildren = [];
    if (rel) {
      try {
        const res = await bridgeRequest(`/local/v1/anchors?file=${encodeURIComponent(rel)}`);
        for (const a of res.anchors || []) {
          fileChildren.push(
            new VigillTreeItem(a.title, vscode.TreeItemCollapsibleState.None, {
              description: `${a.symbolName || rel} · ${a.drift}`,
              icon: a.drift === 'drifted_amber' ? 'warning' : a.kind === 'dead_end' ? 'error' : 'symbol-key',
              command: { command: 'vigill.inspectMemory', title: 'Inspect', arguments: [a.shortId] },
            })
          );
        }
      } catch {
        // Ignore transient anchor fetch error
      }
    }
    if (fileChildren.length === 0) {
      fileChildren.push(
        new VigillTreeItem('No anchored memories on open file', vscode.TreeItemCollapsibleState.None, { icon: 'dash' })
      );
    }
    groups.push(
      new VigillTreeItem('Anchored to Open File', vscode.TreeItemCollapsibleState.Expanded, {
        description: rel ? path.basename(rel) : '',
        icon: 'file-code',
        children: fileChildren,
      })
    );

    const deChildren = [];
    try {
      const deRes = await bridgeRequest('/local/v1/dead-ends');
      for (const de of (deRes.deadEnds || []).slice(0, 10)) {
        deChildren.push(
          new VigillTreeItem(de.title, vscode.TreeItemCollapsibleState.None, {
            description: de.branch,
            icon: 'error',
            command: { command: 'vigill.inspectMemory', title: 'Inspect', arguments: [de.shortId] },
          })
        );
      }
    } catch {
      // Ignore
    }
    groups.push(
      new VigillTreeItem('Dead Ends Guarded', vscode.TreeItemCollapsibleState.Collapsed, {
        description: String(deChildren.length),
        icon: 'shield',
        children: deChildren.length > 0
          ? deChildren
          : [new VigillTreeItem('None recorded', vscode.TreeItemCollapsibleState.None, { icon: 'dash' })],
      })
    );

    return groups;
  }
}

function renderInspectorHtml(detail, nonce) {
  const cap = detail?.capsule || {};
  const title = escapeHtml(cap.title || 'Memory');
  const body = escapeHtml(cap.body || '(empty)');
  const kind = escapeHtml(String(cap.kind || '').replace(/_/g, ' '));
  const tier = escapeHtml(String(cap.trust_tier || '').replace(/_/g, ' '));
  const repo = escapeHtml(cap.repo_id || '');
  const branch = escapeHtml(cap.branch || '');
  const drift = escapeHtml(detail?.drift || 'unanchored');
  const shortId = escapeHtml(String(cap.id || '').replace(/^blake3:/, '').slice(0, 12));
  const anchors = Array.isArray(cap.anchors)
    ? cap.anchors
        .map(
          (a) =>
            `<li><code>${escapeHtml(a.file_path)}${a.symbol_fqn ? ' :: ' + escapeHtml(a.symbol_fqn) : ''}</code></li>`
        )
        .join('')
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #ecece7; color: #18191b; padding: 20px; line-height: 1.5; }
  .meta { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  .chip { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; background: #e2e2dc; border: 1px solid #d4d3cb; color: #46484d; }
  .chip.ok { background: #dfeee6; color: #126943; border-color: #b7dcc8; }
  .chip.accent { background: #f8e4dc; color: #b53a0f; border-color: #f0c0ae; }
  h1 { font-size: 18px; margin: 0 0 14px; letter-spacing: -0.02em; }
  .bay { background: #1a1a1c; color: #e8e8e6; border: 1px solid #323337; border-radius: 8px; padding: 14px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; }
  dl { border-top: 1px solid #d4d3cb; border-bottom: 1px solid #d4d3cb; margin: 16px 0; padding: 4px 0; font-size: 12px; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 5px 0; border-bottom: 1px solid #deddd6; }
  .row:last-child { border-bottom: 0; }
  dt { color: #5c5e63; }
  dd { margin: 0; font-family: ui-monospace, monospace; color: #18191b; }
  .actions { display: flex; gap: 8px; margin-top: 14px; }
  button { cursor: pointer; border-radius: 6px; border: 1px solid #bdbcb2; background: #f4f4f0; color: #18191b; padding: 6px 12px; font-size: 12px; font-weight: 600; }
  button.primary { background: #e5511e; color: #fff; border-color: #cf4415; }
  button.danger { background: #f8e3e1; color: #9f2720; border-color: #e8c0bc; }
</style>
</head>
<body>
  <div class="meta">
    <span class="chip accent">${kind}</span>
    <span class="chip ok">${tier}</span>
    <span class="chip">${shortId}</span>
  </div>
  <h1>${title}</h1>
  <div class="bay">${body}</div>
  <dl>
    <div class="row"><dt>Repository</dt><dd>${repo}</dd></div>
    <div class="row"><dt>Branch</dt><dd>${branch}</dd></div>
    <div class="row"><dt>AST Status</dt><dd>${drift}</dd></div>
  </dl>
  ${anchors ? `<div><strong>Code anchors</strong><ul>${anchors}</ul></div>` : ''}
  <div class="actions">
    <button class="primary" id="pinBtn">Pin to T0</button>
    <button class="danger" id="forgetBtn">Archive</button>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('pinBtn')?.addEventListener('click', () => vscode.postMessage({ type: 'pin' }));
    document.getElementById('forgetBtn')?.addEventListener('click', () => vscode.postMessage({ type: 'forget' }));
  </script>
</body>
</html>`;
}

function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'vigill.openMenu';
  statusBar.text = '$(pulse) Vigill';
  statusBar.tooltip = 'Vigill Shared AI Memory — click for menu';
  statusBar.show();

  const codeLens = new VigillCodeLensProvider();
  const tree = new VigillTreeProvider();
  let lastOverview = null;

  async function refreshAll() {
    try {
      const ov = await bridgeRequest('/local/v1/overview');
      lastOverview = ov;
      const t = ov.telemetry || {};
      if (t.astDrifted > 0) {
        statusBar.text = `$(warning) Vigill: ${t.activeCapsules || 0} · ${t.astDrifted} drifted`;
        statusBar.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      } else {
        statusBar.text = `$(pulse) Vigill: ${t.activeCapsules || 0} · ${t.astGreen || 0} AST✓`;
        statusBar.backgroundColor = undefined;
      }
      statusBar.tooltip = `Vigill @ ${ov.repoId} (${ov.branch})\n${t.deadEndsCount || 0} dead-ends · ${t.secretsScrubbed || 0} scrubbed · ${t.autoInvariants || 0}/32 invariants`;
      tree.refresh(ov);
    } catch {
      lastOverview = null;
      statusBar.text = '$(circle-slash) Vigill: offline';
      statusBar.backgroundColor = undefined;
      statusBar.tooltip = 'Local Vigill bridge not detected. Run `vigill ui` or `vigill watch`.';
      tree.refresh(null);
    }
    codeLens.refresh();
  }

  async function inspectMemory(id) {
    if (!id) return;
    let detail;
    try {
      detail = await bridgeRequest(`/local/v1/memories/${encodeURIComponent(id)}`);
    } catch (err) {
      vscode.window.showErrorMessage(`Vigill: ${err.message}`);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'vigillMemoryInspector',
      `Vigill: ${detail?.capsule?.title || id}`,
      vscode.ViewColumn.Beside,
      { enableScripts: true }
    );
    const nonce = crypto.randomBytes(16).toString('hex');
    panel.webview.html = renderInspectorHtml(detail, nonce);
    panel.webview.onDidReceiveMessage(async (msg) => {
      try {
        if (msg.type === 'pin') {
          const res = await bridgeRequest(`/local/v1/memories/${encodeURIComponent(id)}/pin`, { method: 'POST' });
          vscode.window.showInformationMessage(`Vigill: Pinned to T0 (${res.newId}).`);
          await refreshAll();
        } else if (msg.type === 'forget') {
          await bridgeRequest(`/local/v1/memories/${encodeURIComponent(id)}/forget`, { method: 'POST' });
          vscode.window.showInformationMessage('Vigill: Memory archived.');
          panel.dispose();
          await refreshAll();
        }
      } catch (err) {
        vscode.window.showErrorMessage(`Vigill: ${err.message}`);
      }
    });
  }

  context.subscriptions.push(
    statusBar,
    vscode.window.registerTreeDataProvider('vigill.workspaceView', tree),
    vscode.languages.registerCodeLensProvider(
      SUPPORTED_LANGUAGES.map((language) => ({ language })),
      codeLens
    ),
    vscode.commands.registerCommand('vigill.refresh', refreshAll),
    vscode.commands.registerCommand('vigill.inspectMemory', inspectMemory),
    vscode.commands.registerCommand('vigill.searchMemories', async () => {
      const q = await vscode.window.showInputBox({
        prompt: 'Search local Vigill memories (supports semantic & temporal queries)',
        placeHolder: 'e.g. Stripe webhook retry or last month',
      });
      if (q === undefined) return;
      try {
        const res = await bridgeRequest(`/local/v1/memories?q=${encodeURIComponent(q)}&limit=25`);
        const picks = (res.items || []).map((m) => ({
          label: m.title,
          description: `${m.kind} · ${m.drift} · ${m.shortId}`,
          detail: m.summary,
          id: m.shortId,
        }));
        if (picks.length === 0) {
          vscode.window.showInformationMessage('Vigill: No matching memories.');
          return;
        }
        const chosen = await vscode.window.showQuickPick(picks, { placeHolder: 'Select a memory to inspect' });
        if (chosen) await inspectMemory(chosen.id);
      } catch (err) {
        vscode.window.showErrorMessage(`Vigill: ${err.message}`);
      }
    }),
    vscode.commands.registerCommand('vigill.copyHandoff', async () => {
      const profile = await vscode.window.showQuickPick(['claude', 'codex', 'gemini', 'plain'], {
        placeHolder: 'Select target model handoff profile',
      });
      if (!profile) return;
      try {
        const res = await bridgeRequest('/local/v1/handoff', {
          method: 'POST',
          body: JSON.stringify({ profile }),
        });
        await vscode.env.clipboard.writeText(res.rendered || '');
        vscode.window.showInformationMessage(`Vigill: Copied ${profile} handoff (~${res.estimatedTokens || 0} tokens).`);
      } catch (err) {
        vscode.window.showErrorMessage(`Vigill: ${err.message}`);
      }
    }),
    vscode.commands.registerCommand('vigill.syncNow', async () => {
      try {
        const res = await bridgeRequest('/local/v1/sync', { method: 'POST' });
        vscode.window.showInformationMessage(
          `Vigill synced (${res.tapped} tapped, ${res.orphanedArchived} evicted, ${res.autoInvariants} invariants).`
        );
        await refreshAll();
      } catch (err) {
        vscode.window.showErrorMessage(`Vigill: ${err.message}`);
      }
    }),
    vscode.commands.registerCommand('vigill.openConsole', async () => {
      const { port, storeDir } = getConfig();
      const token = readBridgeToken(storeDir);
      const url = token
        ? `http://127.0.0.1:${port}/app#bridge_token=${encodeURIComponent(token)}&bridge_port=${port}`
        : `http://127.0.0.1:${port}/app`;
      await vscode.env.openExternal(vscode.Uri.parse(url));
    }),
    vscode.commands.registerCommand('vigill.openMenu', async () => {
      const choice = await vscode.window.showQuickPick(
        [
          { label: '$(search) Search local memories', action: 'search' },
          { label: '$(clippy) Copy handoff brief', action: 'handoff' },
          { label: '$(sync) Sync workspace now', action: 'sync' },
          { label: '$(globe) Open local console', action: 'console' },
          { label: '$(refresh) Refresh status', action: 'refresh' },
        ],
        {
          placeHolder: lastOverview
            ? `Vigill @ ${lastOverview.repoId} (${lastOverview.branch})`
            : 'Vigill local bridge offline — run `vigill ui` or `vigill watch`',
        }
      );
      if (!choice) return;
      const map = {
        search: 'vigill.searchMemories',
        handoff: 'vigill.copyHandoff',
        sync: 'vigill.syncNow',
        console: 'vigill.openConsole',
        refresh: 'vigill.refresh',
      };
      await vscode.commands.executeCommand(map[choice.action]);
    }),
    vscode.workspace.onDidSaveTextDocument(() => refreshAll()),
    vscode.window.onDidChangeActiveTextEditor(() => {
      codeLens.refresh();
      tree.refresh(lastOverview);
    })
  );

  const timer = setInterval(refreshAll, 15000);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  refreshAll();
}

function deactivate() {}

module.exports = { activate, deactivate };
