---
name: Khipu Cloud — Machined Panel
description: Tactile warm-stone instrument housing framing a deep anodized charcoal relay bay for cross-vendor AI coding memory.
colors:
  paper: "#ecece7"
  paper-elevated: "#f4f4f0"
  paper-recessed: "#e2e2dc"
  rule: "#d4d3cb"
  rule-strong: "#bdbcb2"
  ink: "#18191b"
  ink-secondary: "#46484d"
  ink-muted: "#5c5e63"
  bay: "#1a1a1c"
  bay-elevated: "#202022"
  bay-rule: "#323337"
  bay-ink: "#e8e8e6"
  bay-ink-secondary: "#9fa2a7"
  bay-muted: "#7f8288"
  signal-orange: "#e5511e"
  signal-orange-hover: "#d44616"
  signal-orange-border: "#cf4415"
  signal-orange-ink: "#ffffff"
  signal-orange-soft: "#f8e4dc"
  signal-orange-text: "#b53a0f"
  verified-emerald: "#1a8a5a"
  verified-emerald-bay: "#34d399"
  verified-emerald-soft: "#dfeee6"
  verified-emerald-text: "#126943"
  relay-cobalt: "#1f5fa6"
  relay-cobalt-bay: "#7dd3fc"
  relay-cobalt-soft: "#e1ecf7"
  dead-end-crimson: "#c8372d"
  dead-end-crimson-soft: "#f8e3e1"
  dead-end-crimson-text: "#9f2720"
typography:
  display:
    fontFamily: "Almarai, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3.0625rem"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "Almarai, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Almarai, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.005em"
  label:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.25
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "\"tnum\" 1, \"zero\" 1"
rounded:
  chip: "4px"
  pill: "6px"
  frame: "8px"
  card: "10px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  section: "80px"
components:
  button-primary:
    backgroundColor: "{colors.signal-orange}"
    textColor: "{colors.signal-orange-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.signal-orange-hover}"
  button-secondary:
    backgroundColor: "{colors.paper-elevated}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 16px"
  button-secondary-hover:
    backgroundColor: "{colors.paper-recessed}"
  button-ghost:
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 16px"
  button-danger:
    backgroundColor: "{colors.dead-end-crimson-soft}"
    textColor: "{colors.dead-end-crimson}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 16px"
  button-bay:
    backgroundColor: "{colors.bay-elevated}"
    textColor: "{colors.bay-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 16px"
  badge-default:
    backgroundColor: "{colors.paper-recessed}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.chip}"
    padding: "2px 8px"
  badge-accent:
    backgroundColor: "{colors.signal-orange-soft}"
    textColor: "{colors.signal-orange-text}"
    rounded: "{rounded.chip}"
    padding: "2px 8px"
  badge-ok:
    backgroundColor: "{colors.verified-emerald-soft}"
    textColor: "{colors.verified-emerald-text}"
    rounded: "{rounded.chip}"
    padding: "2px 8px"
  badge-cool:
    backgroundColor: "{colors.relay-cobalt-soft}"
    textColor: "{colors.relay-cobalt}"
    rounded: "{rounded.chip}"
    padding: "2px 8px"
  badge-bad:
    backgroundColor: "{colors.dead-end-crimson-soft}"
    textColor: "{colors.dead-end-crimson-text}"
    rounded: "{rounded.chip}"
    padding: "2px 8px"
  input:
    backgroundColor: "{colors.paper-elevated}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 12px"
  tab-pill-active:
    backgroundColor: "{colors.paper-elevated}"
    textColor: "{colors.ink}"
    rounded: "{rounded.chip}"
    height: "32px"
    padding: "0 12px"
  sheet:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    width: "440px"
---

# Design System: Khipu Cloud — Machined Panel

## Overview

**Creative North Star: "The Machined Relay Instrument"**

Khipu Cloud replaces the previous undocumented dark UI with a tactile, light-first industrial console inspired by Braun and Dieter Rams appliances. A matte warm-stone housing carries navigation, marketing prose, pricing, documentation, and operational forms, while full-bleed deep anodized charcoal bays frame live agent handoffs, CLI commands, trust-tier routing previews, and the spatial memory graph.

Every surface relies on calibrated 1px hairline grooves, strict chromatic restraint, and crisp tabular readouts rather than glowing gradients, glassmorphism, or decorative shadows. Color acts strictly as functional hardware signage: signal orange operates primary actuators and focus states, emerald marks verified sync and live health, cobalt denotes team vaults and relay payloads, and crimson flags dead ends and destructive actions.

**Key Characteristics:**
- Matte warm-stone outer housing paired with recessed deep anodized charcoal instrument bays.
- Self-hosted neo-grotesque display and body typography (`Almarai` + `Archivo`) grounded by tabular `JetBrains Mono` telemetry.
- Crisp 1px machined hairline dividers over card-soup nesting or heavy drop shadows.
- Strictly functional four-accent palette anchored by signal orange primary actuators.
- Unified surface grammar across **Persuade** (landing, pricing), **Read** (about, blog, support, legal), and **Operate** (authenticated workspace) modes.

## Colors

The palette pairs warm mineral neutrals on the outer housing with cool charcoal neutrals inside recessed instrument bays, reserving saturated hues exclusively for operational signals.

### Primary
- **Signal Orange** (`#e5511e`): Primary action buttons, active tab underlines, active sidebar icons, text caret, focus outlines, benchmark highlight bars, and the first Khipu logo knot. Deepens to `#d44616` on hover with a `#cf4415` hairline border; softens to `#f8e4dc` for badge/banner fills with darkened `#b53a0f` foreground text for accessible contrast on light surfaces.

### Secondary
- **Verified Emerald** (`#1a8a5a` on stone, `#34d399` inside dark bays): Verified handoffs, green checks, active sync status, live AST indicators, and the center Khipu logo knot. Soft background `#dfeee6` pairs with `#126943` badge text for WCAG legibility.

### Tertiary
- **Relay Cobalt** (`#1f5fa6` on stone, `#7dd3fc` inside dark bays): Team vault indicators, shared encrypted payloads, and the right Khipu logo knot. Soft tint `#e1ecf7` frames cobalt status chips.
- **Dead-End Crimson** (`#c8372d`): Failed approaches, inline error alerts, validation borders, and destructive actions (`danger` button variant). Soft tint `#f8e3e1` pairs with `#9f2720` badge text on light surfaces.

### Neutral
- **Housing Stone** (`#ecece7`): Default page ground (`--color-paper`).
- **Elevated Stone** (`#f4f4f0`): Input fields, secondary buttons, active pill tabs, drawer headers, and alternating sections (`--color-paper-2`).
- **Recessed Stone** (`#e2e2dc`): Segmented tab wells, persistent workspace sidebar, footer wash, and scrollbar tracks (`--color-paper-3`).
- **Hairline Groove** (`#d4d3cb`) and **Machined Border** (`#bdbcb2`): 1px section dividers, table rules, and stronger control strokes (`--color-rule`, `--color-rule-2`).
- **Housing Ink** (`#18191b`), **Secondary Ink** (`#46484d`), and **Muted Ink** (`#5c5e63`): Primary headings, body copy, and secondary metadata on stone.
- **Bay Charcoal** (`#1a1a1c`) and **Bay Aperture** (`#202022`): Recessed live handoff bays, trust-tier preview panels, terminal apertures, and bay buttons (`--color-bay`, `--color-bay-2`).
- **Bay Rule** (`#323337`): Internal 1px dividers inside dark instrument bays.
- **Bay Ink** (`#e8e8e6`), **Bay Secondary Ink** (`#9fa2a7`), and **Bay Muted** (`#7f8288`): High-contrast telemetry, descriptions, and metadata inside charcoal bays.

### Named Rules
**The Stone-and-Bay Split Rule.** Light warm-stone (`#ecece7` / `#f4f4f0`) owns prose, controls, and navigation; deep anodized charcoal (`#1a1a1c` / `#202022`) is reserved for recessed instrument bays, live terminal handoffs, CLI install bars, and privacy closing bands.

**The Dual-Calibration Accent Rule.** Functional signal colors step up in luminance when placed inside dark bays (`#34d399` emerald and `#7dd3fc` cobalt) and deepen when rendered as text on soft tinted chips (`#b53a0f`, `#126943`, `#9f2720`).

## Typography

**Display Font:** `Almarai` (self-hosted Latin `700` and `800` WOFF2, falling back to `Archivo, ui-sans-serif, system-ui, sans-serif`). Bold, compact geometric letterforms tuned for tight display headlines with balanced wrapping (`text-wrap: balance`).

**Body / UI Font:** `Archivo` (self-hosted variable `400–700`, Latin and Latin-ext WOFF2, falling back to `ui-sans-serif, system-ui, sans-serif`). Clean neo-grotesque proportions built for crisp interface legibility across both marketing copy and dense operational consoles.

**Label / Monospace Font:** `JetBrains Mono` (self-hosted variable `400–600`, Latin and Latin-ext WOFF2, falling back to `ui-monospace, SFMono-Regular, Menlo, monospace`). Renders terminal transcripts, shell install commands, cryptographic pairing codes, byte sizes, and benchmark readouts with `font-variant-numeric: tabular-nums slashed-zero`.

### Hierarchy
- **Display** (`Almarai` 700, `49px` / `3.0625rem` at `lg`, `44px` at `sm`, `34px` mobile, line-height `1.08`, tracking `-0.015em`): Landing hero headline only.
- **Headline** (`Almarai` 700, `28px–36px` / `46px` on subpage heroes, line-height `1.08–1.12`, tracking `-0.02em`): Section titles and public page headers.
- **Title** (`Almarai` 700, `17px–24px`, line-height `1.25`, tracking `-0.02em`): Sheet drawer headers, pricing column names, card headings, and workflow subheads.
- **Body** (`Archivo` 400–500, `14px–16px`, line-height `1.48–1.6`, `text-wrap: pretty`, max measure `65ch–78ch`): Marketing paragraphs, documentation prose, FAQ answers, and form values.
- **Label** (`Archivo` 500–600, `12px–13.5px`, line-height `1.25`): Navigation links, buttons, tabs, badges, form labels, and table column headers.
- **Mono / Telemetry** (`JetBrains Mono` 400–600, `10px–13px`, tabular slashed-zero numerals; `18px` tracked `0.14em` for CLI pairing codes; `26px–40px` for headline metrics and pricing numerals): Terminal transcripts, install bars, benchmark values, and pairing inputs.

### Surface Mode Guidelines
- **Persuade** (`/` landing, `/pricing`): Uses the full display scale (`34px -> 49px` hero, `28px -> 36px` section heads), full-bleed warm-stone to charcoal bay transitions, and generous `80px–96px` vertical section padding.
- **Read** (`/about`, `/blog`, `/support`, `/privacy`, `/terms`): Constrains reading columns to `920px` container width with `58ch–68ch` prose measure, hairline-divided sections, and accordion-grouped guides.
- **Operate** (`/app`, `/app/dream`, `/app/devices`, `/app/teams`, `/app/billing`, `/app/pair`): Uses fixed `rem`/`px` UI scale anchored by a persistent `240px` recessed sidebar on `lg+`, crisp dense controls (`36px–40px` heights), tabular numerals for telemetry, and inline drawers instead of nested pages.

## Layout

- **Outer shell widths:** Public header, hero deck, and live handoff bay span up to `1344px` (`max-w-[1344px]`); marketing sections and footer align to `1160px` (`max-w-[1160px]`); reading pages align to `920px` (`max-w-[920px]`); auth/pairing cards center at `420px`.
- **Workspace shell:** Persistent sticky `240px` left sidebar (`bg-paper-3`, `1px` right hairline) at `lg` (`>=1024px`) paired with a fluid main canvas; collapses to a `56px` sticky top bar with a left slide-in sheet drawer (`264px`) below `lg`.
- **Hero split:** The landing hero pairs a centered matte-stone console deck (`378px` tall at `lg`, top-padded `49px`) directly above a flush, full-bleed recessed charcoal live handoff bay (`60px` scenario tab bezel + `206px` 3-column aperture grid `1fr / 264px / 1fr` + `43px` 5-column calibrated telemetry strip).
- **Hairline grids over card soup:** Pricing (`3` columns), solo vs. team comparisons (`2` columns), recall metrics (`2` -> `4` columns), and benchmark rows use single `border-y` and `divide-x`/`divide-y` rules instead of individually boxed cards.
- **Header & spacing rhythm:** Sticky public header sits at `69px` height with `px-5 sm:px-8 lg:px-16`. Standard section padding is `py-20 sm:py-24` (`80px–96px`). Control heights follow a compact hardware scale (`32px` sm button / pill tab, `36px–38px` compact CTA, `40px` md button / input, `44px` lg CTA).
- **Breakpoints:** Standard Tailwind responsive steps — `sm` (`640px`), `md` (`768px`), `lg` (`1024px`).

## Elevation & Depth

Machined Panel is predominantly flat and hairline-stratified: hierarchy comes from alternating stone tonal planes (`paper-2`, `paper`, `paper-3`), recessed charcoal bays (`bay`, `bay-2`), and crisp `1px` grooves (`rule`, `rule-2`, `bay-rule`). Ambient elevation is restricted strictly to interactive actuators, floating overlays, and slide-over panels.

### Shadow Vocabulary
- **Actuator Bevel (`.btn-actuator`)**: `inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 1px 2px rgba(24, 25, 27, 0.14)` (resting), lifting to `inset 0 1px 0 rgba(255, 255, 255, 0.26), 0 2px 4px rgba(24, 25, 27, 0.18)` on hover, and compressing to `inset 0 1px 2px rgba(24, 25, 27, 0.22)` on active press. Applied only to `primary` signal-orange buttons.
- **Install Bar Recess**: `inset 0 1px 2px rgba(0, 0, 0, 0.35)`. Seats the dark CLI command bar into the matte-stone hero deck.
- **Active Pill / Nav Lift**: `0 1px 2px rgba(24, 25, 27, 0.06)` (pill tabs) and `0 1px 2px rgba(24, 25, 27, 0.05)` (active sidebar nav and auth/pairing card micro-lift `0 2px 10px rgba(24, 25, 27, 0.05)`).
- **Toast / Notification Elevation**: `0 8px 24px rgba(24, 25, 27, 0.14)`. Lifts live status and error toasts above the workspace canvas.
- **Graph Inspector Drawer**: `-8px 0 24px rgba(24, 25, 27, 0.18)`. Separates the spatial memory detail panel from the canvas.
- **Sheet Overlay Panel**: `0 16px 48px rgba(24, 25, 27, 0.22)` over a `bg-ink/40` backdrop scrim.

### Named Rules
**The Flat-Housing Rule.** Never stack drop shadows inside static sections or pricing grids; use `1px` hairline grooves (`#d4d3cb` / `#323337`) and tonal plane shifts (`#ecece7` <-> `#f4f4f0` <-> `#e2e2dc`) to separate content.

## Shapes

- **Corners stay tight and machined:** Small chips, badges, and active pill-tab thumbs use `4px` (`--radius-chip`); buttons, inputs, segmented tab tracks, alerts, and sidebar links use `6px` (`--radius-pill`); terminal apertures, preview bays, and toasts use `8px`; standalone auth/pairing panels use `10px` (`--radius-card`). The hero install bar uses `7px` with a `5px` inner copy button.
- **Full-pill restraint:** `rounded-full` is kept minimal so UI controls read as precision keys rather than soft consumer bubbles.
- **Borders:** Controls and cards consistently use `1px solid` rules (`rule` for structural grooves, `rule-2` for clickable controls, `bay-rule` inside dark bays).
- **Brand Mark (`KhipuLogo`):** Clean geometric SVG (`viewBox="0 0 28 28"`, stroke-based crossbar and three vertical cords in `currentColor`) knotted with three `r="2.4"` circular tokens in signal orange (`#E5511E`), verified emerald (`#1A8A5A`), and relay cobalt (`#1F5FA6`).
- **Iconography:** `lucide-react` stroke icons (`14px–18px`, `strokeWidth={1.75}` default, `2–2.2` on checkmarks), always paired with `aria-hidden="true"` when decorative.
- **Focus & clipping:** Global `:focus-visible` uses a `2px solid #e5511e` outline offset `2px`; horizontal overflow is clipped at `html`/`body` (`overflow-x: clip`), with `.no-scrollbar` used on horizontally scrollable code bars and tab strips.

## Components

### Buttons (`cloud/src/components/ui/Button.jsx`)
Physical keycaps with crisp 6px corners, 1px borders, `150ms` transitions, and `0.5px` press travel (`active:translate-y-[0.5px]`).
- **Variants:** `primary` (Signal Orange `#e5511e`, white text, `#cf4415` border, `.btn-actuator` bevel, hover `#d44616`), `secondary` (Elevated Stone `#f4f4f0`, `#bdbcb2` border, hover `#e2e2dc`), `ghost` (transparent, secondary ink, hover `#e2e2dc`), `danger` (Crimson soft `#f8e3e1`, crimson text `#c8372d`, hover tinted crimson), `bay` (Bay Aperture `#202022`, bay ink `#e8e8e6`, `#323337` border, hover `#282a2e`).
- **Sizes:** `sm` (`32px` high, `px-3`, `13px`), `md` (`40px`, `px-4`, `14px`), `lg` (`44px`, `px-5`, `14px`), `icon` (`36×36px`).
- **States:** Focus ring `2px solid #e5511e` offset `2px`; disabled drops to `45%` opacity with `pointer-events-none`.

### Badges (`cloud/src/components/ui/Badge.jsx`)
Compact 4px-radius status chips (`2px 8px` padding, `12px` medium, `1px` border) for plan tiers, trust states, and inline savings tags.
- **Variants:** `default` (recessed stone `#e2e2dc`), `accent` (orange soft `#f8e4dc` / `#b53a0f` text), `cool` (cobalt soft `#e1ecf7` / `#1f5fa6` text), `ok` (emerald soft `#dfeee6` / `#126943` text), `bad` (crimson soft `#f8e3e1` / `#9f2720` text), `bay` (charcoal `#202022` / `#323337` border / `#9fa2a7` text).

### Inputs & Fields (`cloud/src/components/ui/Input.jsx`)
Clean recessed-border form controls (`40px` height for `Input`, `PasswordInput`, `Select`; resizable `Textarea` with `10px` vertical padding) on elevated stone (`#f4f4f0`) with `#bdbcb2` borders and `6px` radius.
- **States:** Focus switches border to `#e5511e` with `1px` ring; invalid (`aria-invalid="true"`) shifts border to `#c8372d`; disabled renders at `50%` opacity. `PasswordInput` embeds a trailing visibility toggle icon button (`Eye` / `EyeOff`). `Field` wraps `<label>`, optional `12px` label text, and helper `hint`.

### Tabs (`cloud/src/components/ui/Tabs.jsx`)
Radix-backed accessible tab switchers in two hardware forms:
- **`underline` (default):** Bottom hairline track with `2px` signal-orange active underline and `24px` item gap.
- **`pill` (segmented control):** Recessed stone well (`#e2e2dc`, `1px` rule, `4px` inner padding, `6px` radius) housing `32px` active thumbs lifted on elevated stone (`#f4f4f0`) with `1px` `#bdbcb2` border and micro-shadow.

### Sheet Drawers (`cloud/src/components/ui/Sheet.jsx`)
Radix Dialog slide-over panels for CLI setup, device connection, and mobile navigation over a `40%` ink scrim.
- **Geometry:** Right sheet max `440px` (`border-l`, slides in from right via `khipuSlideInRight`); left mobile workspace drawer `264px` (`border-r`, slides in from left via `khipuSlideInLeft`). Supports `bare` mode (custom inner chrome with `sr-only` title/description) and standard mode (elevated stone header bar with hairline divider and `X` close button).

### Accordion (`cloud/src/components/ui/Accordion.jsx`)
Hairline-separated Radix disclosure rows for pricing FAQs, support FAQs, and blog essays. Trigger renders `15px` medium body type that shifts to signal orange on hover, paired with a `16px` `ChevronDown` rotating `180°` over `200ms` when open. Content prose caps at `68ch`.

### Signature Component: Live Handoff Bay (`cloud/src/components/PublicLanding.jsx`)
Full-bleed anodized charcoal instrument aperture (`#1a1a1c`) seated directly beneath the matte-stone hero deck. Comprises a scrollable scenario `tablist` bezel (`Claude Code to Codex`, `Cursor to Antigravity`, `Laptop to Laptop`), a 3-column aperture grid (`1fr / 264px / 1fr` on `lg`) pairing two bordered monospace terminal frames around the `bay-relay-plate.png` schematic image (`mix-blend-lighten`), and a 5-column horizontal calibrated telemetry bar (`7.4 ms`, `227 tokens`, `95.5%`, `$0`, `Team Vaults`).

### Motion Grammar
All motion uses one damped mechanical easing curve — `cubic-bezier(0.22, 1, 0.36, 1)` — at `0.24s` duration (no bounce, no spring overshoot):
- **Panel/tab swap (`.animate-swap-in`):** `opacity: 0 -> 1` + `translate3d(0, 5px, 0) -> 0` when switching handoff scenarios, benchmark tabs, comparison toggles, vault previews, auth cards, and toasts.
- **Drawer entry (`.animate-sheet-in`, `.animate-sheet-left`):** Pure horizontal `translate3d` slide on `[data-state="open"]`.
- **Control micro-feedback:** `150ms` color/shadow transitions on buttons, inputs, and tabs; `200ms` chevron rotation on accordions; `300ms` bar width interpolation on benchmarks.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` explicitly disables `.animate-swap-in`, `.animate-sheet-in[data-state="open"]`, and `.animate-sheet-left[data-state="open"]` (`animation: none !important`).

## Do's and Don'ts

### Do:
- **Do** keep the light warm-stone housing (`#ecece7` / `#f4f4f0`) as the default ground and place dark anodized charcoal (`#1a1a1c` / `#202022`) only inside recessed instrument bays, install bars, terminal previews, and closing privacy bands.
- **Do** separate pricing columns, comparison lists, telemetry metrics, and FAQ rows with single `1px` hairline grooves (`#d4d3cb` on stone, `#323337` on charcoal).
- **Do** apply `tabular-nums` (`font-variant-numeric: tabular-nums slashed-zero`) via `JetBrains Mono` on all latency numbers, token counts, prices, byte sizes, and pairing codes.
- **Do** use the darkened semantic ink tokens (`#b53a0f`, `#126943`, `#9f2720`) inside soft-tinted badges on stone surfaces, and brighten signal emerald (`#34d399`) and cobalt (`#7dd3fc`) inside dark charcoal bays.
- **Do** keep interactive focus outlines strictly visible (`2px solid #e5511e` with `2px` offset) and pair decorative `lucide-react` icons with `aria-hidden="true"`.
- **Do** honor `prefers-reduced-motion: reduce` on every keyframe animation and keep motion anchored to `cubic-bezier(0.22, 1, 0.36, 1)`.

### Don't:
- **Don't** introduce neon glows, dark-AI radial gradients, frosted glass cards, or unprompted heavy drop shadows on static marketing or dashboard surfaces.
- **Don't** use raw `#e5511e`, `#1a8a5a`, or `#c8372d` text on `#f8e4dc`/`#dfeee6`/`#f8e3e1` soft badge backgrounds where contrast drops below accessible limits.
- **Don't** mix unapproved external font CDNs or drop back to system display faces; keep `Almarai`, `Archivo`, and `JetBrains Mono` self-hosted from `cloud/public/fonts/`.
- **Don't** wrap every list item or metric in a separately shadowed, rounded-xl card box when a hairline-divided grid communicates hierarchy more cleanly.
- **Don't** add fabricated customer testimonials, press quotes, or third-party logos, and don't leak internal direction-contract prose into public UI copy.
- **Don't** bypass the shared primitives in `cloud/src/components/ui/` with ad-hoc button, badge, input, tab, sheet, or accordion styling.
