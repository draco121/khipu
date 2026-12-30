#!/usr/bin/env python3
"""
Vigill Remotion Studio — Self-Healing Master Encoder & Zero-Flicker QA Gate.

1. Scans all frames of a raw Remotion MP4 at 64x36 for any single-frame AB-A
   Chromium/ANGLE GPU compositor hiccup.
2. If any isolated frame(s) glitched, re-renders those exact frame indices
   cleanly in a fresh Chromium instance via `npx remotion still`.
3. Encodes universal mobile/web H.264 High@L4.1 (`avc1`, BT.709, `yuv420p`,
   48 kHz stereo AAC-LC, `+faststart`), verifies `moov < mdat`, and re-scans
   all frames asserting `0` AB-A flickers.
"""

import argparse
import os
import shutil
import struct
import subprocess
import tempfile
import imageio_ffmpeg


def scan_aba_glitches(ff: str, mp4_path: str) -> tuple[int, list[tuple]]:
    raw = subprocess.check_output(
        [ff, "-v", "error", "-i", mp4_path, "-vf", "scale=64:36", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    )
    b = 64 * 36 * 3
    frames = [list(raw[i * b : (i + 1) * b]) for i in range(len(raw) // b)]
    glitches = []
    for i in range(1, len(frames) - 1):
        fp, fc, fn = frames[i - 1], frames[i], frames[i + 1]
        dp = sum(abs(fc[k] - fp[k]) for k in range(b)) / b
        dn = sum(abs(fn[k] - fc[k]) for k in range(b)) / b
        ds = sum(abs(fn[k] - fp[k]) for k in range(b)) / b
        max_p = max(abs(fc[k] - fp[k]) for k in range(b))
        max_n = max(abs(fn[k] - fc[k]) for k in range(b))
        max_s = max(abs(fn[k] - fp[k]) for k in range(b))
        if (dp > 1.2 and dn > 1.2 and ds < min(dp, dn) * 0.55) or (
            max_p > 35 and max_n > 35 and max_s < max_p * 0.55
        ):
            glitches.append((i, round(i / 30.0, 3), round(dp, 2), round(dn, 2), round(ds, 2), max_p, max_s))
    return len(frames), glitches


def verify_faststart(mp4_path: str) -> tuple[int, int]:
    with open(mp4_path, "rb") as f:
        data = f.read()
    pos, atoms = 0, []
    while pos + 8 <= len(data):
        sz, typ = struct.unpack(">I4s", data[pos : pos + 8])
        if sz == 1:
            sz = struct.unpack(">Q", data[pos + 8 : pos + 16])[0]
        elif sz == 0:
            sz = len(data) - pos
        atoms.append((typ.decode("latin1"), pos, sz))
        pos += sz
    moov = next(p for t, p, _ in atoms if t == "moov")
    mdat = next(p for t, p, _ in atoms if t == "mdat")
    if moov >= mdat:
        raise RuntimeError(f"Faststart failed: moov ({moov}) >= mdat ({mdat})")
    return moov, mdat


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--composition", required=True)
    parser.add_argument("--raw", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--props", default=None)
    parser.add_argument(
        "--chrome",
        default="/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
    )
    args = parser.parse_args()

    ff = imageio_ffmpeg.get_ffmpeg_exe()
    studio_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    total, glitches = scan_aba_glitches(ff, args.raw)
    print(f"Initial scan ({total} frames): {len(glitches)} isolated AB-A frame glitch(es)")

    tmp_dir = tempfile.mkdtemp(prefix="vigill-heal-")
    try:
        inputs = ["-i", args.raw]
        filter_chain = []
        if glitches:
            last_label = "[0:v]"
            for idx, g in enumerate(glitches, start=1):
                frame_no = g[0]
                still_path = os.path.join(tmp_dir, f"still_{frame_no:05d}.png")
                print(f"  Healing frame {frame_no} ({g[1]}s) via fresh `remotion still`...")
                cmd = [
                    "npx",
                    "remotion",
                    "still",
                    "src/index.ts",
                    args.composition,
                    still_path,
                    f"--frame={frame_no}",
                    "--chrome-mode=chrome-for-testing",
                    "--gl=angle",
                ]
                if args.props:
                    cmd.append(f"--props={args.props}")
                if os.path.exists(args.chrome):
                    cmd.append(f"--browser-executable={args.chrome}")
                subprocess.check_call(cmd, cwd=studio_dir)
                inputs.extend(["-i", still_path])
                out_label = "[vout]" if idx == len(glitches) else f"[v{idx}]"
                filter_chain.append(f"{last_label}[{idx}:v]overlay=0:0:enable='eq(n,{frame_no})'{out_label}")
                last_label = out_label

        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        encode_cmd = [ff, "-y", "-v", "error", *inputs]
        if filter_chain:
            filter_chain.append(f"{last_label}setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709[vfinal]")
            encode_cmd.extend(["-filter_complex", ";".join(filter_chain), "-map", "[vfinal]", "-map", "0:a"])
        else:
            encode_cmd.extend(["-vf", "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709"])
        encode_cmd.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "slow",
                "-crf",
                "17",
                "-profile:v",
                "high",
                "-level:v",
                "4.1",
                "-pix_fmt",
                "yuv420p",
                "-tag:v",
                "avc1",
                "-color_primaries",
                "bt709",
                "-color_trc",
                "bt709",
                "-colorspace",
                "bt709",
                "-x264-params",
                "colorprim=bt709:transfer=bt709:colormatrix=bt709",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-movflags",
                "+faststart",
                args.out,
            ]
        )
        subprocess.check_call(encode_cmd)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    moov, mdat = verify_faststart(args.out)
    print(f"FASTSTART OK: moov@{moov} < mdat@{mdat}")

    final_total, final_glitches = scan_aba_glitches(ff, args.out)
    print(f"Final verification ({final_total} frames): {len(final_glitches)} AB-A flickers")
    if final_glitches:
        raise RuntimeError(f"Unresolved flickers remain: {final_glitches}")
    print("=== ZERO-FLICKER MASTER VERIFIED ===")


if __name__ == "__main__":
    main()
