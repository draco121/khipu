export function renderMinimalLoginShell({ message = '' } = {}) {
  const safeMsg = String(message || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Unlock | Vigill Observation Canvas</title>
  <link
    rel="icon"
    type="image/svg+xml"
    href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' fill='none'%3E%3Cpath d='M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8' stroke='%232563eb' stroke-width='2.2' stroke-linecap='round'/%3E%3Cpath d='M7.2 14.5L14 23.6L20.8 14.5' stroke='%2314151a' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='miter'/%3E%3Ccircle cx='14' cy='14' r='2.45' fill='%232563eb'/%3E%3C/svg%3E"
  />
  <style>
    :root {
      color-scheme: light;
      --background: #fafaf9;
      --foreground: #14151a;
      --surface-low: #f3f3f1;
      --surface: #eaeae6;
      --border: #e2e2dd;
      --primary: #2563eb;
      --primary-foreground: #ffffff;
      --muted-foreground: #474b57;
      --destructive: #c81e1e;
      --destructive-soft: #fef2f2;
      --elev-modal: 0 20px 48px -12px rgba(20, 21, 26, 0.18), 0 4px 12px rgba(20, 21, 26, 0.08);
    }
    html.dark {
      color-scheme: dark;
      --background: #090a0f;
      --foreground: #f1f3f9;
      --surface-low: #11131a;
      --surface: #181b25;
      --border: #232736;
      --primary: #60a5fa;
      --primary-foreground: #071633;
      --muted-foreground: #adb5c8;
      --destructive: #ff8a8a;
      --destructive-soft: rgba(255, 138, 138, 0.14);
      --elev-modal: 0 24px 56px -12px rgba(0, 0, 0, 0.62), 0 4px 14px rgba(0, 0, 0, 0.36);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      background-color: var(--background);
      background-image:
        radial-gradient(color-mix(in srgb, var(--primary) 22%, transparent) 1px, transparent 1px),
        radial-gradient(ellipse 52% 48% at 78% 36%, rgba(66, 133, 244, 0.18), transparent 70%),
        radial-gradient(ellipse 46% 42% at 62% 68%, rgba(52, 168, 83, 0.14), transparent 70%);
      background-size: 14px 14px, 100% 100%, 100% 100%;
      color: var(--foreground);
      font-family: "Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    header {
      height: 64px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 1.5rem;
      border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
      background: color-mix(in srgb, var(--background) 78%, transparent);
      backdrop-filter: blur(16px);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 0.625rem;
      font-size: 1.125rem;
      font-weight: 500;
      letter-spacing: -0.02em;
    }
    .meta {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.75rem;
      color: var(--muted-foreground);
    }
    main {
      flex: 1;
      display: grid;
      place-items: center;
      padding: 1.5rem 1.25rem;
    }
    .card {
      width: 100%;
      max-width: 26rem;
      background: color-mix(in srgb, var(--surface-low) 92%, transparent);
      backdrop-filter: blur(18px);
      border: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
      border-radius: 24px;
      padding: 2rem;
      box-shadow: var(--elev-modal);
    }
    h1 {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 500;
      letter-spacing: -0.03em;
      line-height: 1.2;
    }
    .sub {
      margin: 0.5rem 0 1.5rem 0;
      font-size: 0.875rem;
      line-height: 1.55;
      color: var(--muted-foreground);
    }
    .pin-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0.5rem;
      padding: 0 0.25rem;
    }
    .pin-label {
      font-size: 0.8125rem;
      font-weight: 500;
      color: var(--foreground);
    }
    .toggle-btn {
      border: 0;
      background: transparent;
      color: var(--muted-foreground);
      font-size: 0.75rem;
      font-weight: 500;
      cursor: pointer;
      padding: 0.25rem 0.5rem;
      border-radius: 9999px;
    }
    .toggle-btn:hover { color: var(--foreground); }
    .pin-wrap {
      position: relative;
    }
    .pin-input {
      position: absolute;
      inset: 0;
      z-index: 2;
      width: 100%;
      height: 100%;
      opacity: 0;
      cursor: pointer;
      font-size: 16px;
    }
    .pin-grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 0.5rem;
    }
    .pin-cell {
      height: 56px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--background);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 1.35rem;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--foreground);
      transition: border-color 150ms cubic-bezier(0.2, 0, 0, 1), box-shadow 150ms cubic-bezier(0.2, 0, 0, 1);
    }
    .pin-cell.filled {
      border-color: color-mix(in srgb, var(--primary) 48%, var(--border));
    }
    .pin-cell.active {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 22%, transparent);
    }
    .submit-btn {
      margin-top: 1.25rem;
      width: 100%;
      height: 48px;
      border: 0;
      border-radius: 9999px;
      background: var(--primary);
      color: var(--primary-foreground);
      font-weight: 500;
      font-size: 0.9375rem;
      letter-spacing: -0.01em;
      cursor: pointer;
    }
    .submit-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .err {
      margin-bottom: 1rem;
      padding: 0.65rem 0.875rem;
      border-radius: 12px;
      border: 1px solid color-mix(in srgb, var(--destructive) 25%, transparent);
      background: var(--destructive-soft);
      color: var(--destructive);
      font-size: 0.8125rem;
      font-weight: 500;
      display: none;
    }
    .err.visible { display: block; }
    .hint {
      margin: 1.25rem 0 0 0;
      text-align: center;
      font-size: 0.75rem;
      color: var(--muted-foreground);
    }
  </style>
  <script>
    (function () {
      try {
        var s = localStorage.getItem('vigill_theme');
        var d = s ? s === 'dark' : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (d) document.documentElement.classList.add('dark');
      } catch (_e) {}
    })();
  </script>
</head>
<body>
  <header>
    <div class="brand">
      <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path d="M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8" stroke="currentColor" stroke-width="2.0" stroke-linecap="round"/>
        <path d="M7.2 14.5L14 23.6L20.8 14.5" stroke="currentColor" stroke-width="2.0" stroke-linecap="round" stroke-linejoin="miter" stroke-miterlimit="6"/>
        <circle cx="14" cy="14" r="2.45" fill="var(--primary)"/>
      </svg>
      <span>Vigill</span>
    </div>
    <span class="meta">Observation Canvas</span>
  </header>
  <main>
    <section class="card">
      <h1>Unlock Observation Canvas</h1>
      <p class="sub">Enter your 6-digit operator PIN to inspect storyboards, previews, and live channel publishing.</p>
      <div id="err-box" class="err${safeMsg ? ' visible' : ''}" role="alert">${safeMsg}</div>
      <form id="login-form">
        <div class="pin-header">
          <label class="pin-label" for="pin">6-digit PIN</label>
          <button id="toggle-pin" class="toggle-btn" type="button">Show</button>
        </div>
        <div class="pin-wrap">
          <input
            id="pin"
            name="pin"
            class="pin-input"
            type="text"
            inputmode="numeric"
            pattern="[0-9]*"
            autocomplete="one-time-code"
            maxlength="6"
            aria-label="6-digit Canvas PIN"
            autofocus
            required
          />
          <div class="pin-grid" id="pin-grid" aria-hidden="true">
            <div class="pin-cell"></div>
            <div class="pin-cell"></div>
            <div class="pin-cell"></div>
            <div class="pin-cell"></div>
            <div class="pin-cell"></div>
            <div class="pin-cell"></div>
          </div>
        </div>
        <button id="submit-btn" class="submit-btn" type="submit" disabled>Unlock Canvas</button>
      </form>
      <p class="hint">Rate-limited PIN auth · HttpOnly session cookies · Query-string tokens disabled.</p>
    </section>
  </main>
  <script>
    const form = document.getElementById('login-form');
    const pinInput = document.getElementById('pin');
    const pinGrid = document.getElementById('pin-grid');
    const cells = Array.from(pinGrid.children);
    const toggleBtn = document.getElementById('toggle-pin');
    const submitBtn = document.getElementById('submit-btn');
    const errBox = document.getElementById('err-box');
    let showDigits = false;
    let isFocused = document.activeElement === pinInput;
    let submitting = false;

    function renderCells() {
      const val = pinInput.value.replace(/\\D/g, '').slice(0, 6);
      if (pinInput.value !== val) pinInput.value = val;
      const activeIdx = Math.min(val.length, 5);
      cells.forEach((cell, idx) => {
        const ch = val[idx] || '';
        cell.textContent = ch ? (showDigits ? ch : '•') : '';
        cell.classList.toggle('filled', Boolean(ch));
        cell.classList.toggle('active', isFocused && idx === activeIdx && val.length < 6);
      });
      submitBtn.disabled = submitting || val.length !== 6;
    }

    async function doLogin() {
      const val = pinInput.value.replace(/\\D/g, '').slice(0, 6);
      if (submitting || val.length !== 6) return;
      submitting = true;
      errBox.classList.remove('visible');
      renderCells();
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ pin: val }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          errBox.textContent = body.error || 'Authentication failed (' + res.status + ')';
          errBox.classList.add('visible');
          pinInput.value = '';
          pinInput.focus();
          return;
        }
        window.location.replace('/');
      } catch (_err) {
        errBox.textContent = 'Network error communicating with canvas server.';
        errBox.classList.add('visible');
      } finally {
        submitting = false;
        renderCells();
      }
    }

    toggleBtn.addEventListener('click', () => {
      showDigits = !showDigits;
      toggleBtn.textContent = showDigits ? 'Hide' : 'Show';
      renderCells();
      pinInput.focus();
    });
    pinInput.addEventListener('focus', () => { isFocused = true; renderCells(); });
    pinInput.addEventListener('blur', () => { isFocused = false; renderCells(); });
    pinInput.addEventListener('input', () => {
      errBox.classList.remove('visible');
      renderCells();
      if (pinInput.value.replace(/\\D/g, '').length === 6) {
        doLogin();
      }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      doLogin();
    });
    renderCells();
  </script>
</body>
</html>`;
}
