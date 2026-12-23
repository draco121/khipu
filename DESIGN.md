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

<!-- impeccable:design-map -->
Name: Khipu Cloud — Machined Panel
Colors: primary: signal-orange #e5511e; secondary: verified-emerald #1a8a5a; tertiary: relay-cobalt #1f5fa6; neutral: paper #ecece7; primary: signal-orange-hover #d44616 (+25 more in the sidecar)
Fonts: Almarai (display, headline, title); Archivo (body, label); JetBrains Mono (mono)
Type sizes: display 3.0625rem, headline 2.25rem, title 1.25rem, body 0.9375rem, label 0.75rem, mono 0.75rem
Spacing: xs 4px, sm 8px, md 16px, lg 24px, xl 32px, section 80px
Radius: chip 4px, pill 6px, frame 8px, card 10px, full 9999px
North Star: "The Machined Relay Instrument"
Rules:
- The Stone-and-Bay Split Rule. Light warm-stone (`#ecece7` / `#f4f4f0`) owns prose, controls, and navigation; deep anodized charcoal (`#1a1a1c` / `#202022`) is reserved for recessed instrument bays, live terminal handoffs, CLI install bars, and privacy closing bands.
- (+2 more)
Elevation:
- Actuator Bevel (`.btn-actuator`): inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 1px 2px rgba(24, 25, 27, 0.14)
- Install Bar Recess: inset 0 1px 2px rgba(0, 0, 0, 0.35)
- Active Pill / Nav Lift: 0 1px 2px rgba(24, 25, 27, 0.06)
- Toast / Notification Elevation: 0 8px 24px rgba(24, 25, 27, 0.14)
- Graph Inspector Drawer: -8px 0 24px rgba(24, 25, 27, 0.18)
- Sheet Overlay Panel: 0 16px 48px rgba(24, 25, 27, 0.22)
Don't:
- Don't introduce neon glows, dark-AI radial gradients, frosted glass cards, or unprompted heavy drop shadows on static marketing or dashboard surfaces.
- Don't use raw `#e5511e`, `#1a8a5a`, or `#c8372d` text on `#f8e4dc`/`#dfeee6`/`#f8e3e1` soft badge backgrounds where contrast drops below accessible limits.
- Don't mix unapproved external font CDNs or drop back to system display faces; keep `Almarai`, `Archivo`, and `JetBrains Mono` self-hosted from `cloud/public/fonts/`.
- Don't wrap every list item or metric in a separately shadowed, rounded-xl card box when a hairline-divided grid communicates hierarchy more cleanly.
- Don't add fabricated customer testimonials, press quotes, or third-party logos, and don't leak internal direction-contract prose into public UI copy.
- Don't bypass the shared primitives in `cloud/src/components/ui/` with ad-hoc button, badge, input, tab, sheet, or accordion styling.
Components (9): Motion Grammar, Primary Button, Secondary Button, Bay Button, Status Badges, Form Input, Pill Tab Switcher, CLI Install Bar, Khipu Brand Mark
Map: cloud/src/components/ui/Button.jsx
Map: cloud/src/components/ui/Badge.jsx
Map: cloud/src/components/ui/Input.jsx
Map: cloud/src/components/ui/Tabs.jsx
Map: cloud/src/components/ui/Sheet.jsx
Map: cloud/src/components/ui/Accordion.jsx
Map: cloud/src/components/PublicLanding.jsx
Map: cloud/public/fonts/
Full: .impeccable/design-full.md (read a section when you need its detail)
