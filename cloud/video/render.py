#!/usr/bin/env python3
"""Deterministic Hyperframe-style HTML-to-MP4 renderer for Khipu product demo."""

from pathlib import Path
import subprocess
import sys
from playwright.sync_api import sync_playwright

FPS = 30
DURATION_SEC = 24
TOTAL_FRAMES = FPS * DURATION_SEC
WIDTH = 1280
HEIGHT = 720
POSTER_TIME = 15.6  # Crisp Scene 3 moment: Cursor auto-loaded Claude's context

ROOT = Path(__file__).resolve().parent
CLOUD_DIR = ROOT.parent
HTML_FILE = ROOT / "khipu-demo.html"
OUT_DIR = CLOUD_DIR / "public" / "demo"
OUT_MP4 = OUT_DIR / "khipu-demo.mp4"
OUT_POSTER = OUT_DIR / "khipu-demo-poster.png"
PREVIEW_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "91dbfb02-a64c-4b99-a517-5a8e0fbe1945/scratch/demo_keyframes"
)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

    ffmpeg_cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-r",
        str(FPS),
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(OUT_MP4),
    ]

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            headless=True,
            args=["--no-sandbox", "--disable-gpu-sandbox"],
        )
        page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1)
        page.goto(HTML_FILE.as_uri(), wait_until="load")
        page.evaluate("() => document.fonts.ready")

        # Export crisp PNG poster frame + 5 scene inspection stills
        for label, ts in [
            ("scene1", 3.0),
            ("scene2", 9.8),
            ("scene3", POSTER_TIME),
            ("scene4", 19.9),
            ("scene5", 23.2),
        ]:
            page.evaluate("(t) => window.seekTo(t)", ts)
            shot = page.screenshot(type="png")
            (PREVIEW_DIR / f"{label}.png").write_bytes(shot)
            if ts == POSTER_TIME:
                OUT_POSTER.write_bytes(shot)

        proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.stdin is not None

        for frame in range(TOTAL_FRAMES):
            t = frame / FPS
            page.evaluate("(t) => window.seekTo(t)", t)
            buf = page.screenshot(type="jpeg", quality=92)
            proc.stdin.write(buf)
            if (frame + 1) % 120 == 0:
                print(f"Rendered {frame + 1}/{TOTAL_FRAMES} frames...", flush=True)

        proc.stdin.close()
        stderr = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
        ret = proc.wait()
        browser.close()

        if ret != 0:
            print(stderr, file=sys.stderr)
            raise SystemExit(ret)

    size_kb = OUT_MP4.stat().st_size / 1024
    print(f"Success: {OUT_MP4} ({size_kb:.1f} KB), poster: {OUT_POSTER}")


if __name__ == "__main__":
    main()
