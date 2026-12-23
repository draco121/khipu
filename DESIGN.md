---
name: Vigill Cloud — Neo-Brutalist Drafting System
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

# Design System: Vigill Cloud — Neo-Brutalist Drafting System

<!-- impeccable:design-map -->
Name: Vigill Cloud — Neo-Brutalist Drafting System
Colors: primary: signal-vermilion #ff5a1f; secondary: verified-emerald #12804a; tertiary: relay-cobalt #1d4ed8; neutral: paper #f4f1ea; primary: signal-vermilion-text #b83708 (+20 more in the sidecar)
Fonts: Schibsted Grotesk (display, headline, title, body, label); JetBrains Mono (mono)
Type sizes: display 5.25rem, headline 3rem, title 1.5rem, body 1rem, label 0.875rem, mono 0.84375rem
Spacing: sm 8px, md 16px, lg 24px, xl 32px
Radius: default 2px
North Star: "The Neo-Brutalist Drafting Board"
Rules:
- The Zero-Glass Rule. Never use backdrop blur, translucent panels, neon glows, or soft RGBA shadows anywhere in the interface; separate layers exclusively with solid fills, 2px solid #0d0d0d borders, and unblurred offset shadows.
- The Accessible Signal Rule. Pair filled #ff5a1f and #ffd600 surfaces with #0d0d0d ink text, deepen small accent text on light paper to #b83708, and brighten status text inside #111111 terminal bays to #34d399 and #60a5fa.
- The Hard-Offset Rule. Every shadow must have zero blur radius and zero spread using solid `#0d0d0d` or `#ff5a1f` offsets; hovering lifts `-1px, -1px` and pressing settles `+2px, +2px` down to `1px 1px 0 #0d0d0d`.
Don't:
- Don't introduce `backdrop-filter`, glassmorphism, translucent dark cards, ambient glows, or blurred `rgba(...)` drop shadows.
- Don't re-add `<video>` demos or decorative CSS background grid gradients when the live axonometric 3D backdrop carries the story.
- Don't use raw `#ff5a1f` for small body text on `#f4f1ea` or `#ffffff` where contrast drops below accessible thresholds; use `#b83708` instead.
- Don't mix oversized border radii (`8px`, `12px`, `rounded-xl`) into the `2px` Neo-Brutalist surface grammar.
- Don't place unbacked headings over active 3D scene elements inside the `1160px` central reading column.
Do:
- Do use warm drafting paper (`#f4f1ea`), solid white cards (`#ffffff`), recessed paper (`#e8e3d8`), and inverted terminal bays (`#111111`) framed by `2px solid #0d0d0d` borders.
- Do use unblurred hard offset shadows (`3px`, `4px`, `5px`, `6px`, or `8px` offset in solid `#0d0d0d` or `#ff5a1f`) and `.brutal-press` tactile feedback on interactive controls.
- Do keep `Schibsted Grotesk` and `JetBrains Mono` self-hosted from `cloud/public/fonts/` and apply `tabular-nums` (`slashed-zero`) on all benchmarks, prices, counts, and timestamps.
- (+2 more)
Components (11): Buttons, Status Badges, Form Controls, Tabs, CLI Install Slab, Vigill Brand Mark, Primary Button, Secondary Button, Dark Button, Form Input, Pill Tab Switcher
Map: cloud/src/components/ui/
Map: cloud/public/fonts/
Full: .impeccable/design-full.md (read a section when you need its detail)
