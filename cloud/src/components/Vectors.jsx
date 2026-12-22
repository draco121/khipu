import React from 'react';

export function KhipuMark({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="khipu-mark"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="7"
        fill="var(--color-paper-3)"
        stroke="var(--color-rule-2)"
        strokeWidth="1.25"
      />
      <path
        d="M7 9.5H25"
        stroke="var(--color-ink-2)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M11 9.5V22.5M16 9.5V24.5M21 9.5V20"
        stroke="var(--color-muted)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle cx="11" cy="15.5" r="2.4" fill="var(--color-accent)" />
      <circle cx="16" cy="20.5" r="2.4" fill="var(--color-cool)" />
      <circle cx="21" cy="14" r="2.4" fill="var(--color-ok)" />
    </svg>
  );
}

export function ZeroKnowledgeSchematic() {
  return (
    <figure className="schematic-wrap">
      <svg
        viewBox="0 0 760 132"
        fill="none"
        role="img"
        aria-label="Zero-knowledge sync pipeline: local harnesses seal memory with Ed25519 and XChaCha20-Poly1305 before uploading ciphertext deltas to paired machines"
        className="schematic-svg"
      >
        {/* Node 1: Local Harnesses */}
        <rect
          x="12"
          y="22"
          width="168"
          height="88"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-rule-2)"
          strokeWidth="1.2"
        />
        <circle cx="30" cy="40" r="3.5" fill="var(--color-accent)" />
        <text x="42" y="44" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Local harnesses
        </text>
        <text
          x="26"
          y="67"
          fill="var(--color-muted)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          Claude, Antigravity
        </text>
        <text
          x="26"
          y="85"
          fill="var(--color-muted)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          Codex, Cursor, MCP
        </text>

        {/* Arrow 1 */}
        <path
          d="M180 66H216"
          stroke="var(--color-rule-2)"
          strokeWidth="1.4"
          strokeDasharray="3 3"
        />
        <path
          d="M211 61L217 66L211 71"
          stroke="var(--color-accent)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Node 2: Client Seal */}
        <rect
          x="220"
          y="16"
          width="196"
          height="100"
          rx="8"
          fill="var(--color-paper)"
          stroke="var(--color-accent)"
          strokeWidth="1.25"
        />
        <rect
          x="234"
          y="30"
          width="14"
          height="11"
          rx="2.5"
          stroke="var(--color-accent)"
          strokeWidth="1.4"
        />
        <path
          d="M237.5 30V27.5C237.5 25.5 239 24 241 24C243 24 244.5 25.5 244.5 27.5V30"
          stroke="var(--color-accent)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <text x="256" y="40" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Client-side AEAD seal
        </text>
        <text
          x="234"
          y="64"
          fill="var(--color-accent)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          XChaCha20-Poly1305
        </text>
        <text
          x="234"
          y="82"
          fill="var(--color-muted)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          Key: ~/.khipu/key.ed25519
        </text>
        <text
          x="234"
          y="100"
          fill="var(--color-ok)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          Plaintext never leaves device
        </text>

        {/* Arrow 2 */}
        <path d="M416 66H452" stroke="var(--color-cool)" strokeWidth="1.5" />
        <path
          d="M447 61L453 66L447 71"
          stroke="var(--color-cool)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Node 3: Zero-Knowledge Relay */}
        <rect
          x="456"
          y="22"
          width="142"
          height="88"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-cool)"
          strokeWidth="1.2"
        />
        <circle cx="474" cy="40" r="3.5" fill="var(--color-cool)" />
        <text x="486" y="44" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Khipu relay
        </text>
        <text
          x="470"
          y="67"
          fill="var(--color-cool)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          Ciphertext only
        </text>
        <text
          x="470"
          y="85"
          fill="var(--color-muted)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          CRDT digest index
        </text>

        {/* Arrow 3 */}
        <path d="M598 66H630" stroke="var(--color-ok)" strokeWidth="1.5" />
        <path
          d="M625 61L631 66L625 71"
          stroke="var(--color-ok)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Node 4: Paired Machines */}
        <rect
          x="634"
          y="22"
          width="114"
          height="88"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-rule-2)"
          strokeWidth="1.2"
        />
        <circle cx="650" cy="40" r="3.5" fill="var(--color-ok)" />
        <text x="661" y="44" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Machines
        </text>
        <text
          x="648"
          y="67"
          fill="var(--color-muted)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          macOS · Linux
        </text>
        <text
          x="648"
          y="85"
          fill="var(--color-muted)"
          fontSize="11"
          fontFamily="var(--font-outlier)"
        >
          Verified merge
        </text>
      </svg>
    </figure>
  );
}

export function EmptyVaultVector() {
  return (
    <svg
      width="88"
      height="56"
      viewBox="0 0 88 56"
      fill="none"
      aria-hidden="true"
      className="state-vector"
    >
      <rect
        x="4"
        y="8"
        width="52"
        height="36"
        rx="6"
        fill="var(--color-paper-3)"
        stroke="var(--color-rule-2)"
        strokeWidth="1.25"
      />
      <path
        d="M14 19H46M14 27H38M14 35H30"
        stroke="var(--color-rule-2)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <rect
        x="50"
        y="22"
        width="32"
        height="26"
        rx="5"
        fill="var(--color-paper-2)"
        stroke="var(--color-cool)"
        strokeWidth="1.25"
      />
      <rect
        x="61"
        y="34"
        width="10"
        height="8"
        rx="2"
        stroke="var(--color-accent)"
        strokeWidth="1.4"
      />
      <path
        d="M63.5 34V31.5C63.5 30.1 64.6 29 66 29C67.4 29 68.5 30.1 68.5 31.5V34"
        stroke="var(--color-accent)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function EmptyMachinesVector() {
  return (
    <svg
      width="96"
      height="56"
      viewBox="0 0 96 56"
      fill="none"
      aria-hidden="true"
      className="state-vector"
    >
      <rect
        x="4"
        y="12"
        width="30"
        height="22"
        rx="4"
        fill="var(--color-paper-3)"
        stroke="var(--color-rule-2)"
        strokeWidth="1.25"
      />
      <path d="M1 38H37" stroke="var(--color-rule-2)" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M38 23H58"
        stroke="var(--color-accent)"
        strokeWidth="1.4"
        strokeDasharray="3 3"
      />
      <circle cx="48" cy="23" r="3" fill="var(--color-accent)" />
      <rect
        x="62"
        y="12"
        width="30"
        height="22"
        rx="4"
        fill="var(--color-paper-3)"
        stroke="var(--color-cool)"
        strokeWidth="1.25"
      />
      <path d="M59 38H95" stroke="var(--color-cool)" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M69 21L72 24L69 27M75 27H81"
        stroke="var(--color-ink-2)"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CliHandshakeVector() {
  return (
    <svg
      viewBox="0 0 460 64"
      fill="none"
      aria-hidden="true"
      className="handshake-svg"
    >
      <rect
        x="1"
        y="10"
        width="136"
        height="44"
        rx="6"
        fill="var(--color-paper-3)"
        stroke="var(--color-rule-2)"
        strokeWidth="1.2"
      />
      <path
        d="M16 27L21 32L16 37M26 37H35"
        stroke="var(--color-accent)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="44"
        y="36"
        fill="var(--color-ink-2)"
        fontSize="12"
        fontFamily="var(--font-outlier)"
      >
        khipu login
      </text>

      <path
        d="M137 32H179"
        stroke="var(--color-rule-2)"
        strokeWidth="1.4"
        strokeDasharray="3 3"
      />
      <path
        d="M174 28L180 32L174 36"
        stroke="var(--color-accent)"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <rect
        x="182"
        y="14"
        width="102"
        height="36"
        rx="6"
        fill="var(--color-accent-soft)"
        stroke="var(--color-accent)"
        strokeWidth="1.2"
      />
      <text
        x="198"
        y="36"
        fill="var(--color-accent)"
        fontSize="12"
        fontFamily="var(--font-outlier)"
      >
        XXXX-YYYY
      </text>

      <path d="M284 32H324" stroke="var(--color-ok)" strokeWidth="1.4" />
      <path
        d="M319 28L325 32L319 36"
        stroke="var(--color-ok)"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <rect
        x="327"
        y="10"
        width="132"
        height="44"
        rx="6"
        fill="var(--color-paper-3)"
        stroke="var(--color-ok)"
        strokeWidth="1.2"
      />
      <circle cx="345" cy="32" r="7" fill="var(--color-ok-soft)" stroke="var(--color-ok)" strokeWidth="1.2" />
      <path
        d="M342 32L344.2 34.2L348.5 29.8"
        stroke="var(--color-ok)"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x="360" y="36" fill="var(--color-ink)" fontSize="12" fontWeight="500">
        Machine linked
      </text>
    </svg>
  );
}

export function EmptyTeamsVector() {
  return (
    <svg
      width="96"
      height="56"
      viewBox="0 0 96 56"
      fill="none"
      aria-hidden="true"
      className="state-vector"
    >
      <circle
        cx="22"
        cy="20"
        r="7"
        fill="var(--color-paper-3)"
        stroke="var(--color-accent)"
        strokeWidth="1.25"
      />
      <circle
        cx="74"
        cy="20"
        r="7"
        fill="var(--color-paper-3)"
        stroke="var(--color-cool)"
        strokeWidth="1.25"
      />
      <circle
        cx="48"
        cy="38"
        r="8"
        fill="var(--color-paper-2)"
        stroke="var(--color-ok)"
        strokeWidth="1.25"
      />
      <path
        d="M28 24L41 34M68 24L55 34M29 20H67"
        stroke="var(--color-rule-2)"
        strokeWidth="1.25"
        strokeDasharray="3 3"
      />
      <rect
        x="44.5"
        y="35"
        width="7"
        height="5.5"
        rx="1.5"
        stroke="var(--color-ok)"
        strokeWidth="1.2"
      />
    </svg>
  );
}
