---
name: Khipu Cloud — Neo-Brutalist Drafting System
description: Warm architectural drafting paper (#f4f1ea), pitch-black 2px ink borders (#0d0d0d), hard unblurred offset shadows (4px 4px 0 #0d0d0d), bold signal accents (vermilion, emerald, cobalt, crimson, drafting yellow), self-hosted Schibsted Grotesk and JetBrains Mono, and a bleeding axonometric 3D demo backdrop.
colors:
  paper: "#f4f1ea"
  paper-elevated: "#ffffff"
  paper-recessed: "#e8e3d8"
  rule: "#0d0d0d"
  ink: "#0d0d0d"
  ink-secondary: "#242424"
  ink-muted: "#4f4c45"
  bay: "#111111"
  bay-elevated: "#1c1c1c"
  bay-rule: "#3a3a3a"
  bay-ink: "#f4f1ea"
  bay-ink-secondary: "#d4d0c5"
  bay-muted: "#a6a298"
  signal-vermilion: "#ff5a1f"
  signal-vermilion-text: "#b83708"
  signal-vermilion-soft: "#ffe2d6"
  verified-emerald: "#12804a"
  verified-emerald-bay: "#34d399"
  verified-emerald-soft: "#d2f8e3"
  relay-cobalt: "#1d4ed8"
  relay-cobalt-bay: "#60a5fa"
  relay-cobalt-soft: "#dbeafe"
  dead-end-crimson: "#c81e1e"
  dead-end-crimson-soft: "#fee2e2"
  drafting-yellow: "#ffd600"
typography:
  display:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "5.25rem"
    fontWeight: 900
    lineHeight: 0.98
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 900
    lineHeight: 1.03
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 900
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  body:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.55
  label:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.84375rem"
    fontWeight: 500
    lineHeight: 1.5
    fontFeature: "\"tnum\" 1, \"zero\" 1"
rounded:
  default: "2px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.signal-vermilion}"
    textColor: "{colors.ink}"
    rounded: "{rounded.default}"
    padding: "0 16px"
    height: "40px"
  button-secondary:
    backgroundColor: "{colors.paper-elevated}"
    textColor: "{colors.ink}"
    rounded: "{rounded.default}"
    padding: "0 16px"
    height: "40px"
  button-dark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.default}"
    padding: "0 16px"
    height: "40px"
  button-bay:
    backgroundColor: "{colors.bay-elevated}"
    textColor: "{colors.bay-ink}"
    rounded: "{rounded.default}"
    padding: "0 16px"
    height: "40px"
  badge-accent:
    backgroundColor: "{colors.signal-vermilion}"
    textColor: "{colors.ink}"
    rounded: "{rounded.default}"
    padding: "2px 8px"
  badge-ok:
    backgroundColor: "{colors.verified-emerald-soft}"
    textColor: "{colors.ink}"
    rounded: "{rounded.default}"
    padding: "2px 8px"
  badge-highlight:
    backgroundColor: "{colors.drafting-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.default}"
    padding: "2px 8px"
  input:
    backgroundColor: "{colors.paper-elevated}"
    textColor: "{colors.ink}"
    rounded: "{rounded.default}"
    padding: "0 12px"
    height: "40px"
  tab-pill-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.default}"
    padding: "0 14px"
    height: "36px"
  card-surface:
    backgroundColor: "{colors.paper-elevated}"
    textColor: "{colors.ink}"
    rounded: "{rounded.default}"
    padding: "24px"
  card-dark:
    backgroundColor: "{colors.bay}"
    textColor: "{colors.bay-ink}"
    rounded: "{rounded.default}"
    padding: "20px"
---

# Design System: Khipu Cloud — Neo-Brutalist Drafting System

## Overview
**Creative North Star: "The Neo-Brutalist Drafting Board"**

Khipu Cloud trades translucent glass and soft drop shadows for an unapologetically flat, high-contrast drafting table rendered on warm architectural paper (#f4f1ea). Every card, control, terminal bay, and modal sits flush inside pitch-black 2px ink borders (#0d0d0d) backed by solid, unblurred offset shadows.

Color behaves like technical highlighter tape and signal stamps rather than ambient lighting. Signal vermilion (#ff5a1f) drives primary actuators and focus states, drafting yellow (#ffd600) flags featured plans and live relay moments, emerald (#12804a) marks verified memory and sync health, cobalt (#1d4ed8) identifies team vaults, and crimson (#c81e1e) marks dead ends and destructive states.

**Key Characteristics:**
- Warm architectural drafting paper (#f4f1ea) paired with pure white cards (#ffffff), recessed stone bands (#e8e3d8), and stark inverted terminal bays (#111111).
- Zero Liquid Glass: no backdrop blur, no translucent dark overlays, no radial glows, and no soft ambient shadows.
- Self-hosted variable Schibsted Grotesk (400–900) paired with tabular JetBrains Mono for CLI commands, benchmarks, and handoff traces.
- Live bleeding axonometric 3D demo backdrop built with flat-shaded geometry and #0d0d0d edge outlines instead of a static demo video.
- Consistent 2px corner radius, 2px solid #0d0d0d borders, and hard unblurred offset shadows across marketing, docs, auth, and workspace views.

## Colors
High-contrast ink-on-paper palette where saturated signal accents carry functional meaning and never wash across decorative gradients.

### Primary
- **Signal Vermilion** (#ff5a1f): Primary button fill, active underline tabs, brand knot, and hard focus/offset highlights (always paired with #0d0d0d ink text on filled surfaces).
- **Signal Vermilion Text** (#b83708): Deepened accessible vermilion used for small text and inline code on light paper surfaces.
- **Signal Vermilion Soft** (#ffe2d6): Solid tinted alert surface for warnings and device revocation notices.

### Secondary
- **Verified Emerald** (#12804a): Verified AST checks, success checkmarks, brand knot, and locked-vault 3D brackets.
- **Verified Emerald (Bay)** (#34d399): Brightened emerald text inside inverted dark terminal bays (#111111).
- **Verified Emerald Soft** (#d2f8e3): Solid status banner fill for confirmed actions and savings indicators.

### Tertiary
- **Relay Cobalt** (#1d4ed8): Engineering team vault checkmarks, icons, and third brand knot.
- **Relay Cobalt (Bay)** (#60a5fa): Brightened cobalt prompt accent inside inverted dark terminal bays (#111111).
- **Relay Cobalt Soft** (#dbeafe): Solid background for team vault badges and icon chips.
- **Dead-End Crimson** (#c81e1e): Rejected approaches, validation errors, and destructive state outlines.
- **Dead-End Crimson Soft** (#fee2e2): Solid error alert and danger button surface.
- **Drafting Yellow** (#ffd600): High-visibility highlight slab for the Pro pricing plan, live relay beat card, active CTA bands, offline banners, and Draft-mode vault brackets.

### Neutral
- **Drafting Paper** (#f4f1ea): Default full-page canvas ground and sticky top header surface.
- **Elevated Paper** (#ffffff): Solid white fill for cards, form inputs, secondary buttons, and spec strips.
- **Recessed Paper** (#e8e3d8): Alternating section bands, benchmark ground, segmented tab tracks, and keyboard keycaps.
- **Ink Rule** (#0d0d0d): Universal 2px border, divider, shadow fill, active pill background, and 4-column footer ground.
- **Primary Ink** (#0d0d0d): Display headlines, primary body copy, icons, and high-contrast text on bright signal fills.
- **Secondary Ink** (#242424): Supporting body paragraphs and list copy on drafting paper.
- **Muted Ink** (#4f4c45): Secondary metadata, captions, and inactive labels clearing accessible contrast on #f4f1ea and #ffffff.
- **Terminal Bay** (#111111): Inverted dark surface for CLI install slabs, handoff transcripts, trust-tier previews, and code blocks.
- **Terminal Bay Elevated** (#1c1c1c): Header bar strip inside inverted terminal bays and bay buttons.
- **Terminal Bay Rule** (#3a3a3a): Internal divider inside dark terminal bays.
- **Bay Ink** (#f4f1ea): Primary monospace and body text inside dark terminal bays.
- **Bay Ink Secondary** (#d4d0c5): Secondary result prose and footer notes inside dark terminal bays.
- **Bay Muted** (#a6a298): Uppercase key labels inside dark terminal bays.

### Named Rules
**The Zero-Glass Rule.** Never use backdrop blur, translucent panels, neon glows, or soft RGBA shadows anywhere in the interface; separate layers exclusively with solid fills, 2px solid #0d0d0d borders, and unblurred offset shadows.
**The Accessible Signal Rule.** Pair filled #ff5a1f and #ffd600 surfaces with #0d0d0d ink text, deepen small accent text on light paper to #b83708, and brighten status text inside #111111 terminal bays to #34d399 and #60a5fa.

## Typography
**Display / Body Fonts:** Schibsted Grotesk (self-hosted variable 400–900, fallback `ui-sans-serif, system-ui, sans-serif`) for tight, heavy architectural headlines and crisp readable copy.
**Mono Font:** JetBrains Mono (self-hosted 400–600, fallback `ui-monospace, SFMono-Regular, Menlo, monospace`) with tabular slashed-zero numerals (`font-variant-numeric: tabular-nums slashed-zero`) for CLI commands, benchmarks, timestamps, pricing figures, and handoff logs.

### Hierarchy
- **Display** (900, clamp 2.75rem–5.25rem, line-height 0.98, tracking -0.04em): Landing hero headline only.
- **Headline** (900, 34px–52px / 3rem nominal, line-height 1.03, tracking -0.035em): Major section titles and public page headers.
- **Title** (900, 20px–32px / 1.5rem nominal, line-height 1.08, tracking -0.03em): Card headings, pricing tiers, form headings, and dialog headers.
- **Body** (500, 15px–19px / 1rem nominal, line-height 1.55): Marketing copy, documentation prose, FAQ answers, and list items.
- **Label** (700, 12px–15px / 0.875rem nominal, line-height 1.25, tracking -0.01em): Buttons, top navigation, tabs, badges, form labels, and table headers.
- **Mono** (500–700, 11.5px–14px / 0.84375rem nominal, line-height 1.5, tabular-nums): CLI install command, badges, benchmark readouts, code blocks, and terminal previews.

## Layout
Spacious drafting-board grids with bold full-width 2px horizontal rules dividing major narrative bands.
- **Containers:** Wide shell `1280px` (`max-w-[1280px]`) for header, spec strip, tools rail, and 4-column footer; editorial landing sections `1160px` (`max-w-[1160px]`); public subpages `960px` (`max-w-[960px]`); legal pages `860px` (`max-w-[860px]`); hero copy column `920px` (`max-w-[920px]`).
- **Chrome:** Sticky `68px` `#f4f1ea` top navigation bar with a `2px solid #0d0d0d` bottom rule and stark `#0d0d0d` active nav pills; `#0d0d0d` 4-column bottom footer featuring brand summary, copyable CLI command, Product/Resources/Trust links, and supported tools strip.
- **Breakpoints:** `sm` (`640px`), `md` (`768px`), `lg` (`1024px`), `xl` (`1280px`).
- **Backdrop Clearance:** On the landing page, 3D hero blocks and `#vaults` brackets stay strictly outside the `1160px` central reading column, and `#vaults` heading wrappers carry solid `#f4f1ea` backing to guarantee contrast on narrower laptops.

## Elevation & Depth
Depth is graphic and orthogonal rather than atmospheric: every elevated element casts a crisp, solid, zero-blur offset shadow straight to the bottom-right.

**Shadow Vocabulary:**
- `card` (`4px 4px 0 #0d0d0d`): Standard cards, toasts, banners, and dashboard panels.
- `card-lg` (`6px 6px 0 #0d0d0d`): Feature comparison slabs, pricing highlight cards, and accordion containers.
- `card-dark` (`5px 5px 0 #0d0d0d`): Inverted `#111111` terminal bays and CLI handoff panels.
- `button` (`3px 3px 0 #0d0d0d`): Resting primary, secondary, and danger buttons plus pill tab rails.
- `button-hover` (`4px 4px 0 #0d0d0d`): Hover state with `-1px, -1px` mechanical lift.
- `button-dark` (`3px 3px 0 #ff5a1f`): Dark `#0d0d0d` CTA buttons and inverted bay buttons with vermilion shadow accent.
- `input-focus` (`3px 3px 0 #ff5a1f`): Focused form inputs, selects, and textareas.
- `palette` (`8px 8px 0 #0d0d0d`): Active demo beat card and command palette dialog overlay.

### Named Rules
**The Hard-Offset Rule.** Every shadow must have zero blur radius and zero spread using solid `#0d0d0d` or `#ff5a1f` offsets; hovering lifts `-1px, -1px` and pressing settles `+2px, +2px` down to `1px 1px 0 #0d0d0d`.

## Shapes
Square-shouldered architectural drafting geometry across DOM and WebGL alike.
- **Corner Radius:** Uniformly `2px` across buttons, cards, badges, inputs, tabs, terminal bays, keycaps, and skip links.
- **Borders:** Universal `2px solid #0d0d0d` structural edges (`border-2`), with `1px` permitted only on tiny inline `<kbd>` keycaps.
- **3D Geometry:** Flat-shaded axonometric blocks wrapped in crisp `THREE.EdgesGeometry` (`#0d0d0d` ink lines) with solid black offset silhouette blocks behind each mesh.

## Components
All shared primitives live in `cloud/src/components/ui/` and enforce crisp `2px` borders, `2px` radii, and tactile `.brutal-press` motion.

- **Buttons** (`Button.jsx`): Solid tactile keycaps (`rounded-[2px] border-2 border-[#0d0d0d] font-bold`). Variants: `primary` (`#ff5a1f` fill, `#0d0d0d` text, `3px 3px 0 #0d0d0d`), `secondary` (`#ffffff` fill, hovers to `#ffd600`), `dark` (`#0d0d0d` fill, `#f4f1ea` text, `3px 3px 0 #ff5a1f`), `bay` (`#1c1c1c` fill, `#f4f1ea` border/text, `3px 3px 0 #ff5a1f`), `danger` (`#fee2e2` fill, `#991b1b` text), and `ghost` (transparent until hover border). Sizes: `sm` (`36px`), `md` (`40px`), `lg` (`48px`), `icon` (`36×36px`). Focus outline: `3px solid #ff5a1f` with `2px` offset. Disabled opacity: `0.45`.
- **Status Badges** (`Badge.jsx`): Compact uppercase monospace tags (`11.5px`, `px-2 py-0.5`, `border-2 border-[#0d0d0d]`, `rounded-[2px]`). Variants: `default` (`#e8e3d8`), `accent` (`#ff5a1f`), `highlight` (`#ffd600`), `ok` (`#bbf7d0`), `cool` (`#dbeafe`), `bad` (`#fecaca` / `#991b1b` text), and `bay` (`#111111` / `#f4f1ea` text).
- **Form Controls** (`Input.jsx`): Solid `#ffffff` `40px` inputs, selects, password inputs with reveal toggle, and resizable textareas (`border-2 border-[#0d0d0d]`, `rounded-[2px]`). Focus replaces outline with a hard `3px 3px 0 #ff5a1f` offset shadow; `aria-invalid="true"` switches border and shadow to `#c81e1e`.
- **Tabs** (`Tabs.jsx`): Two variants built on Radix Tabs: `underline` (`border-b-2 border-[#0d0d0d]` with `4px` `#ff5a1f` active bar) and `pill` (recessed `#e8e3d8` rail with `2px` `#0d0d0d` border, `3px 3px 0 #0d0d0d`, and solid `#0d0d0d` active thumb with `#f4f1ea` text).
- **Navigation & 4-Column Footer** (`App.jsx`): Sticky `68px` `#f4f1ea` top bar with `KhipuLogo`, center navigation links where active routes flip to solid `#0d0d0d` pills with `#f4f1ea` text, and right-aligned auth CTA. Bottom footer uses solid `#0d0d0d` background with `#f4f1ea` ink, 4 balanced columns, and a bottom supported-tools bar.
- **CLI Install Slab** (`PublicLanding.jsx`): Inverted `50px` `#111111` bar (`border-2 border-[#0d0d0d] shadow-[4px_4px_0_#0d0d0d]`) showing `#ff5a1f` prompt + monospace install command and a `#f4f1ea` Copy button hovering to `#ffd600`.
- **Live Bleeding 3D Demo Backdrop** (`BrutalistBackdropWorld.jsx`): Fixed full-viewport Three.js scene (`z-0`, `pointer-events-none`) recreating the Claude Code → Khipu AST Relay → Cursor handoff live on scroll with zero `<video>` tags. Hero blocks glide off-screen by scroll `0.24`; the relay cord and yellow memory packet sweep through Beats 01–03 while kicking a crimson dead-end cube leftward; `#vaults` exits the relay early (`0.45 → 0.54`) and brackets the outer viewport margins with morphing Draft (`#ffd600`) ↔ Verified (`#12804a`) monoliths.
- **Khipu Brand Mark** (`KhipuLogo.jsx`): Square-capped Andean knotted cord SVG (`28×28` viewBox) with three `#0d0d0d`-stroked signal knots in `#ff5a1f`, `#12804a`, and `#1d4ed8`.

## Do's and Don'ts

### Do:
- **Do** use warm drafting paper (`#f4f1ea`), solid white cards (`#ffffff`), recessed paper (`#e8e3d8`), and inverted terminal bays (`#111111`) framed by `2px solid #0d0d0d` borders.
- **Do** use unblurred hard offset shadows (`3px`, `4px`, `5px`, `6px`, or `8px` offset in solid `#0d0d0d` or `#ff5a1f`) and `.brutal-press` tactile feedback on interactive controls.
- **Do** keep `Schibsted Grotesk` and `JetBrains Mono` self-hosted from `cloud/public/fonts/` and apply `tabular-nums` (`slashed-zero`) on all benchmarks, prices, counts, and timestamps.
- **Do** maintain strong text contrast: `#0d0d0d` text on `#ff5a1f` / `#ffd600` fills, `#b83708` for small vermilion text on light surfaces, and `#34d399` / `#60a5fa` inside `#111111` terminal bays.
- **Do** keep bleeding 3D backdrop geometry strictly in the outer viewport margins when headings appear, and honor `prefers-reduced-motion: reduce` on every transition and WebGL loop.

### Don't:
- **Don't** introduce `backdrop-filter`, glassmorphism, translucent dark cards, ambient glows, or blurred `rgba(...)` drop shadows.
- **Don't** re-add `<video>` demos or decorative CSS background grid gradients when the live axonometric 3D backdrop carries the story.
- **Don't** use raw `#ff5a1f` for small body text on `#f4f1ea` or `#ffffff` where contrast drops below accessible thresholds; use `#b83708` instead.
- **Don't** mix oversized border radii (`8px`, `12px`, `rounded-xl`) into the `2px` Neo-Brutalist surface grammar.
- **Don't** place unbacked headings over active 3D scene elements inside the `1160px` central reading column.
