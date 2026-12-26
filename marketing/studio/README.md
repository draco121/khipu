# Vigill Antigravity Motion Graphics Studio

Zero-slop, brand-locked programmatic video pipeline for **Instagram Reels**, **X**, and **Threads** (`1080×1920`, `30 fps`, H.264/AAC MP4). Rendered deterministically frame-by-frame via Playwright's headless Chromium and piped straight into FFmpeg — zero screen-record jitter, zero AI-generated stock slop, exact Vigill typography (`Plus Jakarta Sans` + `JetBrains Mono`) and unified 3-primitive Watchpoint logo.

## Free ElevenLabs Alternatives

| Option | Cost / License | Best For | Setup Notes |
| :--- | :--- | :--- | :--- |
| **`edge-tts`** *(default here)* | Free, no API key | Crisp neural narration + exact millisecond `WordBoundary` timestamps for kinetic captions | Installed in `~/.local/share/vigill-studio-venv`. Default voice: `en-US-AndrewMultilingualNeural` (alternates: `en-US-BrianMultilingualNeural`, `en-US-AvaMultilingualNeural`, `en-GB-RyanNeural`). |
| **Kokoro-82M (`kokoro-onnx` / `kokoro-tts`)** | Free, **Apache 2.0** (100% offline) | Private local CPU synthesis with zero network calls (~300 MB ONNX model) | `pip install kokoro-tts` (voices: `am_michael`, `am_fenrir`, `af_heart`). Great fallback when offline or if you want fully local synthesis. |
| **Chatterbox** *(Resemble AI)* | Free, **MIT** (local GPU) | Zero-shot cloning of the founder's own voice from a 10s phone recording | Install in a GPU environment when you want your exact personal voice reading scripts with expressive emotion control. |

## Quick Render (Reel #1 — Day 1 Hero Video)

```bash
# 1. Generate broadcast-mastered (-14 LUFS) voiceover + millisecond word timings + subtle cut SFX
~/.local/share/vigill-studio-venv/bin/python marketing/studio/tts.py \
  --text "Your AI assistant has amnesia every time you switch tools. You plan in Claude Code, refactor in Cursor, run tests in Codex — and explain the exact same decisions five times a day. Vigill fixes that quietly. One lightweight local memory shared across all six tools, saved as plain Markdown notes on your laptop. Free to start on two devices at vigill.dev." \
  --sentences-json '["Your AI assistant has amnesia every time you switch tools.","You plan in Claude Code, refactor in Cursor, run tests in Codex","Vigill fixes that quietly.","One lightweight local memory shared across all six tools","Free to start on two devices at vigill.dev."]' \
  --out-audio marketing/videos/reel-01-audio.wav \
  --out-timings marketing/videos/reel-01-timings.json

# 2. Render 1080x1920 @ 30fps MP4 + 3x2 visual QA contact sheet
PATH="$HOME/.local/share/node/bin:$PATH" node marketing/studio/render.mjs \
  --html marketing/studio/reel-01-context-rot.html \
  --audio marketing/videos/reel-01-audio.wav \
  --timings marketing/videos/reel-01-timings.json \
  --out marketing/videos/reel-01-context-rot.mp4 \
  --qa-sheet marketing/videos/reel-01-qa-sheet.png
```

## Studio v2 — Opus-Level Craft, Sound Design & Parallel Rendering
- **`tts.py` v2:** Free `edge-tts` neural narration (`-14 LUFS`, 48kHz stereo WAV) + exact `WordBoundary` millisecond timestamps + optional `--sfx-spec` procedural sound design:
  - Transition air whooshes (filtered noise sweeps, `-22 dB`)
  - Glass UI lock-in chimes (`523Hz + 784Hz + 1047Hz`, `-21 dB`)
  - Mechanical keyboard micro-clicks synced to terminal typing (`-23 dB`)
  - Ultra-subtle architectural pulse bed (`-31 dB`, fades cleanly at loop edges)
- **`shaderBackdrop.mjs`:** Imports the exact production GLSL ES 1.00 shaders from `cloud/src/components/shaders/vigillShaders.js` (served at `/shaders/` by `render.mjs`), crossfading live between **4-color Gemini LED Dot-Matrix** and **Tri-Plane GPU ASCII** (`16`-glyph `JetBrains Mono` atlas) with zero duplicated shader code.
- **`render.mjs` v2:** Parallel multi-tab Chromium renderer (`--concurrency 2..4`) piping frames into `imageio-ffmpeg` (**`libx264`**) with explicit **`H.264 High@L4.1`, `bt709`, `yuv420p`, `avc1`, `AAC-LC 48kHz stereo`, `-movflags +faststart`**.

## Templates Ready
- `reel-01-context-rot.html` — Format B (AI Amnesia Hero Reel, 31.7s)
- `reel-02-split-screen-handoff.html` — Format A (3D Split-Screen Race + Racing Bar Chart + Seamless Loop, 26.2s)

## Notes
- `marketing/videos/` is gitignored so rendered MP4/WAV artifacts stay local.
- Reels safe zone enforced in every template: `top >= 180px`, `bottom <= 1580px`, `left >= 64px`, `right <= 940px`.

## Remotion 4 + React Three Fiber 3D Studio (v3)
- **Workspace:** `marketing/remotion-studio/` (`remotion@4.0.551`, `@remotion/three`, `three`, `@react-three/fiber`)
- **Plugin & Direction:** Official Remotion Antigravity plugin (`4.0.551`, 14 skills) + **Kuchi MCP** (`https://kuchi.kalarislabs.com/mcp`) for frame-by-frame pacing & transition blueprints.
- **3-Gate Artifact Review Workflow:** See `.agent/skills/vigill-video-director/SKILL.md`:
  1. **Gate 1 (`storyboard.md`):** Kuchi blueprint → scene-by-scene 3D camera, shader, asset & voiceover plan
  2. **Gate 2 (`keyframes-review.md`):** Fast `npx remotion still` keyframe carousel approved visually before full MP4 render
  3. **Gate 3 (`release-qa.md`):** `-14 LUFS` `tts.py` audio + `H.264 High@L4.1 +faststart` render + `ffprobe` & visual QA contact sheet
- **Quick commands:**
  ```bash
  cd marketing/remotion-studio
  npm run studio       # Interactive timeline preview
  npm run still:ph     # Fast 16:9 3D keyframe still
  npm run still:reel   # Fast 9:16 3D keyframe still
  npm run render:ph    # Render 16:9 3D MP4
  npm run render:reel  # Render 9:16 3D MP4
  ```
