import React from 'react';

export function KhipuMark({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label="Khipu knotted-cord mark"
      className="khipu-mark"
    >
      <title>Khipu knotted-cord mark</title>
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
      {/* Desktop horizontal vector schematic (generous padding, zero clipping) */}
      <svg
        viewBox="0 0 840 138"
        fill="none"
        role="img"
        aria-label="Zero-knowledge sync pipeline: local harnesses seal memory with Ed25519 and XChaCha20-Poly1305 before uploading ciphertext deltas to paired machines"
        className="schematic-svg schematic-svg--desktop"
      >
        <title>Zero-knowledge end-to-end encrypted sync pipeline</title>
        {/* Node 1: Local Harnesses */}
        <rect
          x="10"
          y="22"
          width="178"
          height="94"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-rule-2)"
          strokeWidth="1.2"
        />
        <circle cx="28" cy="42" r="3.5" fill="var(--color-accent)" />
        <text x="40" y="46" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Local harnesses
        </text>
        <text
          x="24"
          y="71"
          fill="var(--color-muted)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          Claude, Antigravity
        </text>
        <text
          x="24"
          y="91"
          fill="var(--color-muted)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          Codex, Cursor, Windsurf
        </text>

        {/* Arrow 1 */}
        <path
          d="M188 69H220"
          stroke="var(--color-rule-2)"
          strokeWidth="1.4"
          strokeDasharray="3 3"
        />
        <path
          d="M215 64L221 69L215 74"
          stroke="var(--color-accent)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Node 2: Client Seal */}
        <rect
          x="224"
          y="16"
          width="226"
          height="106"
          rx="8"
          fill="var(--color-paper)"
          stroke="var(--color-accent)"
          strokeWidth="1.25"
        />
        <rect
          x="238"
          y="31"
          width="14"
          height="11"
          rx="2.5"
          stroke="var(--color-accent)"
          strokeWidth="1.4"
        />
        <path
          d="M241.5 31V28.5C241.5 26.5 243 25 245 25C247 25 248.5 26.5 248.5 28.5V31"
          stroke="var(--color-accent)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <text x="260" y="41" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Client-side AEAD seal
        </text>
        <text
          x="238"
          y="66"
          fill="var(--color-accent)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          XChaCha20-Poly1305
        </text>
        <text
          x="238"
          y="85"
          fill="var(--color-muted)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          ~/.khipu/key.ed25519
        </text>
        <text
          x="238"
          y="104"
          fill="var(--color-ok)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          Plaintext stays local
        </text>

        {/* Arrow 2 */}
        <path d="M450 69H482" stroke="var(--color-cool)" strokeWidth="1.5" />
        <path
          d="M477 64L483 69L477 74"
          stroke="var(--color-cool)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Node 3: Zero-Knowledge Relay */}
        <rect
          x="486"
          y="22"
          width="158"
          height="94"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-cool)"
          strokeWidth="1.2"
        />
        <circle cx="504" cy="42" r="3.5" fill="var(--color-cool)" />
        <text x="516" y="46" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Khipu relay
        </text>
        <text
          x="500"
          y="71"
          fill="var(--color-cool)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          Ciphertext only
        </text>
        <text
          x="500"
          y="91"
          fill="var(--color-muted)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          CRDT digest index
        </text>

        {/* Arrow 3 */}
        <path d="M644 69H676" stroke="var(--color-ok)" strokeWidth="1.5" />
        <path
          d="M671 64L677 69L671 74"
          stroke="var(--color-ok)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Node 4: Paired Machines */}
        <rect
          x="680"
          y="22"
          width="150"
          height="94"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-rule-2)"
          strokeWidth="1.2"
        />
        <circle cx="698" cy="42" r="3.5" fill="var(--color-ok)" />
        <text x="710" y="46" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Paired machines
        </text>
        <text
          x="694"
          y="71"
          fill="var(--color-muted)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          macOS, Linux, Win
        </text>
        <text
          x="694"
          y="91"
          fill="var(--color-ok)"
          fontSize="10.5"
          fontFamily="var(--font-outlier)"
        >
          Verified merge
        </text>
      </svg>

      {/* Mobile vertical vector schematic (zero horizontal scrollbar or text clipping on 375px) */}
      <svg
        viewBox="0 0 360 356"
        fill="none"
        role="img"
        aria-label="Zero-knowledge sync pipeline stacked vertically for mobile screens"
        className="schematic-svg schematic-svg--mobile"
      >
        <title>Zero-knowledge end-to-end encrypted sync pipeline</title>
        <rect
          x="8"
          y="8"
          width="344"
          height="66"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-rule-2)"
          strokeWidth="1.2"
        />
        <circle cx="24" cy="28" r="3.5" fill="var(--color-accent)" />
        <text x="36" y="32" fill="var(--color-ink)" fontSize="13" fontWeight="500">
          1. Local harnesses
        </text>
        <text x="24" y="54" fill="var(--color-muted)" fontSize="10.5" fontFamily="var(--font-outlier)">
          Claude, Antigravity, Codex, Cursor
        </text>

        <path d="M180 74V94" stroke="var(--color-accent)" strokeWidth="1.4" />
        <path d="M175 89L180 95L185 89" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />

        <rect
          x="8"
          y="98"
          width="344"
          height="74"
          rx="8"
          fill="var(--color-paper)"
          stroke="var(--color-accent)"
          strokeWidth="1.25"
        />
        <text x="24" y="122" fill="var(--color-ink)" fontSize="13" fontWeight="500">
          2. Client-side AEAD seal
        </text>
        <text x="24" y="143" fill="var(--color-accent)" fontSize="10.5" fontFamily="var(--font-outlier)">
          XChaCha20-Poly1305 (local Ed25519)
        </text>
        <text x="24" y="161" fill="var(--color-ok)" fontSize="10.5" fontFamily="var(--font-outlier)">
          Plaintext stays local
        </text>

        <path d="M180 172V192" stroke="var(--color-cool)" strokeWidth="1.4" />
        <path d="M175 187L180 193L185 187" stroke="var(--color-cool)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />

        <rect
          x="8"
          y="196"
          width="344"
          height="62"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-cool)"
          strokeWidth="1.2"
        />
        <circle cx="24" cy="216" r="3.5" fill="var(--color-cool)" />
        <text x="36" y="220" fill="var(--color-ink)" fontSize="13" fontWeight="500">
          3. Khipu zero-knowledge relay
        </text>
        <text x="24" y="242" fill="var(--color-cool)" fontSize="10.5" fontFamily="var(--font-outlier)">
          Ciphertext envelopes and digests
        </text>

        <path d="M180 258V278" stroke="var(--color-ok)" strokeWidth="1.4" />
        <path d="M175 273L180 279L185 273" stroke="var(--color-ok)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />

        <rect
          x="8"
          y="282"
          width="344"
          height="64"
          rx="8"
          fill="var(--color-paper-2)"
          stroke="var(--color-ok)"
          strokeWidth="1.2"
        />
        <circle cx="24" cy="302" r="3.5" fill="var(--color-ok)" />
        <text x="36" y="306" fill="var(--color-ink)" fontSize="13" fontWeight="500">
          4. Paired developer machines
        </text>
        <text x="24" y="328" fill="var(--color-muted)" fontSize="10.5" fontFamily="var(--font-outlier)">
          Verified Ed25519 CRDT merge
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
      role="img"
      aria-label="Encrypted vault empty state diagram"
      className="state-vector"
    >
      <title>Encrypted vault empty state diagram</title>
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
      role="img"
      aria-label="Linked machines empty state diagram"
      className="state-vector"
    >
      <title>Linked machines empty state diagram</title>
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
      role="img"
      aria-label="CLI device pairing handshake: khipu login generates an 8-character code to link a machine"
      className="handshake-svg"
    >
      <title>CLI device pairing handshake diagram</title>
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
      <circle
        cx="345"
        cy="32"
        r="7"
        fill="var(--color-ok-soft)"
        stroke="var(--color-ok)"
        strokeWidth="1.2"
      />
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
      role="img"
      aria-label="Team keyring vaults empty state diagram"
      className="state-vector"
    >
      <title>Team keyring vaults empty state diagram</title>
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
