#!/usr/bin/env python3
"""Vigill Studio v2 — Free Neural Voiceover + Tactile Sound Design + -14 LUFS Mastering.

Generates natural neural speech using edge-tts (free, zero API key) with exact
WordBoundary millisecond timestamps, computes sentence-aligned scene cuts,
synthesizes layered procedural sound design (transition air whooshes, glass UI
lock-in chimes, mechanical terminal key clicks, subtle architectural sub-bed),
and masters audio to -14 LUFS (48kHz stereo WAV).
"""

import argparse
import asyncio
import json
import math
import os
import random
import struct
import subprocess
import sys
import tempfile
import wave

import edge_tts

SAMPLE_RATE = 48000


def parse_args():
    p = argparse.ArgumentParser(description="Generate mastered voiceover + tactile SFX + word timings.")
    p.add_argument("--text", help="Voiceover script text.")
    p.add_argument("--text-file", help="Path to UTF-8 text file with script.")
    p.add_argument("--out-audio", required=True, help="Output mastered WAV path.")
    p.add_argument("--out-timings", required=True, help="Output JSON timings path.")
    p.add_argument("--voice", default="en-US-AndrewMultilingualNeural", help="edge-tts voice name.")
    p.add_argument("--rate", default="+6%%", help="Speech rate adjustment (e.g. +6%%, +0%%).")
    p.add_argument("--outro-pad", type=float, default=1.4, help="Trailing hold seconds for end card.")
    p.add_argument("--sentences-json", help="Optional JSON array of sentence strings for scene alignment.")
    p.add_argument("--sfx-spec", help="Optional JSON string or path defining whooshes/chimes/typing/subBed cues.")
    return p.parse_args()


async def synthesize(text: str, voice: str, rate: str, raw_mp3: str):
    comm = edge_tts.Communicate(text, voice, rate=rate, boundary="WordBoundary")
    words = []
    with open(raw_mp3, "wb") as f:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype == "WordBoundary":
                start_ms = round(chunk["offset"] / 10_000.0, 1)
                dur_ms = round(chunk["duration"] / 10_000.0, 1)
                words.append({
                    "word": chunk["text"],
                    "startMs": start_ms,
                    "endMs": round(start_ms + dur_ms, 1),
                })
    return words


def probe_duration_sec(path: str) -> float:
    out = subprocess.check_output([
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        path,
    ], text=True).strip()
    return float(out)


def compute_scene_cuts(words, sentences, total_dur_sec):
    if not sentences or len(sentences) < 2 or not words:
        n = 5
        return [round(i * total_dur_sec / n, 3) for i in range(n)]

    norm = lambda s: "".join(ch.lower() for ch in s if ch.isalnum())
    word_norms = [norm(w["word"]) for w in words]

    cuts = [0.0]
    cursor = 0
    for s_idx, sent in enumerate(sentences):
        tokens = [norm(t) for t in sent.split() if norm(t)]
        if s_idx == 0:
            cursor = min(len(words) - 1, max(0, len(tokens) - 2))
            continue
        found = None
        if len(tokens) >= 2:
            for i in range(max(0, cursor - 2), len(word_norms) - 1):
                if word_norms[i] == tokens[0] and word_norms[i + 1] == tokens[1]:
                    found = i
                    break
        if found is None and tokens:
            for i in range(max(0, cursor - 2), len(word_norms)):
                if word_norms[i] == tokens[0]:
                    found = i
                    break
        if found is not None:
            t_sec = max(cuts[-1] + 0.9, words[found]["startMs"] / 1000.0 - 0.08)
            cuts.append(round(t_sec, 3))
            cursor = found + max(1, len(tokens) - 2)
        else:
            frac = s_idx / len(sentences)
            cuts.append(round(max(cuts[-1] + 0.9, frac * (total_dur_sec - 1.2)), 3))
    return cuts


def resolve_sfx_spec(raw_spec, cuts, total_dur_sec):
    """Load optional SFX cue JSON or build clean defaults tied to scene cuts."""
    if raw_spec:
        if os.path.exists(raw_spec):
            return json.loads(open(raw_spec, "r", encoding="utf-8").read())
        return json.loads(raw_spec)
    return {
        "whooshes": [round(t, 3) for t in cuts[1:]],
        "chimes": [round(cuts[-1] + 0.05, 3)] if len(cuts) > 1 else [],
        "typing": [],
        "subBed": True,
        "subPulse": [round(t, 3) for t in cuts[1:]],
    }


def add_sub_pulse(buf, t_sec, amp=0.068, dur=0.22):
    n = len(buf)
    start = int(max(0.0, t_sec) * SAMPLE_RATE)
    length = int(dur * SAMPLE_RATE)
    phase = 0.0
    for i in range(length):
        idx = start + i
        if idx >= n:
            break
        u = i / SAMPLE_RATE
        freq = 96.0 - (42.0 * (u / dur))
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        env = math.sin(min(1.0, u / 0.008) * (math.pi / 2.0)) * math.exp(-u * 15.0)
        buf[idx] += amp * env * math.sin(phase)


def add_whoosh(buf, t_sec, amp=0.078, dur=0.34, seed=1):
    """Band-limited sweeping filtered-noise air whoosh (~-22 dB)."""
    n = len(buf)
    rng = random.Random(int(t_sec * 1000) + seed)
    start = int(max(0.0, t_sec - dur * 0.42) * SAMPLE_RATE)
    length = int(dur * SAMPLE_RATE)
    lp = 0.0
    prev_lp = 0.0
    for i in range(length):
        idx = start + i
        if idx >= n:
            break
        u = i / max(1, length - 1)
        # Bell curve envelope peaking near transition center
        env = math.sin(u * math.pi) ** 1.7
        # Sweeping cutoff via 1-pole LP/BP blend
        cutoff = 0.03 + 0.24 * math.sin(u * math.pi)
        white = rng.uniform(-1.0, 1.0)
        lp += cutoff * (white - lp)
        bp = lp - prev_lp
        prev_lp = lp
        buf[idx] += amp * env * (lp * 0.45 + bp * 1.45)


def add_glass_chime(buf, t_sec, amp=0.088, dur=0.62, freqs=(523.25, 783.99, 1046.5)):
    """Crisp harmonic glass UI lock-in chime (~-21 dB)."""
    n = len(buf)
    start = int(max(0.0, t_sec) * SAMPLE_RATE)
    length = int(dur * SAMPLE_RATE)
    weights = [1.0, 0.55, 0.22]
    for i in range(length):
        idx = start + i
        if idx >= n:
            break
        u = i / SAMPLE_RATE
        attack = min(1.0, u / 0.005)
        sig = 0.0
        for f, w in zip(freqs, weights):
            sig += w * math.sin(2.0 * math.pi * f * u) * math.exp(-u * (5.2 + f * 0.004))
        buf[idx] += amp * attack * sig * 0.62


def add_typing_clicks(buf, start_sec, end_sec, count, amp=0.068):
    """Tactile mechanical key micro-clicks (~-23 dB) synced to terminal typing."""
    n = len(buf)
    rng = random.Random(int(start_sec * 1000) + count)
    span = max(0.05, end_sec - start_sec)
    for k in range(max(1, int(count))):
        jitter = rng.uniform(-0.012, 0.012)
        t_key = start_sec + (k / max(1, count)) * span + jitter
        pos = int(max(0.0, t_key) * SAMPLE_RATE)
        length = int(0.018 * SAMPLE_RATE)
        pitch = rng.uniform(1800.0, 2900.0)
        for i in range(length):
            idx = pos + i
            if idx >= n:
                break
            u = i / SAMPLE_RATE
            env = math.exp(-u * 260.0)
            click = 0.65 * math.sin(2.0 * math.pi * pitch * u) + 0.35 * rng.uniform(-1.0, 1.0)
            buf[idx] += amp * env * click


def add_architectural_bed(buf, total_dur_sec, amp=0.028):
    """Ultra-subtle low pulsing ambient bed (~-31 dB) so zero dead air exists."""
    n = len(buf)
    fade_len = int(0.9 * SAMPLE_RATE)
    for i in range(n):
        t = i / SAMPLE_RATE
        # Soft fade in/out at loop boundaries for seamless looping
        fade_in = min(1.0, i / max(1, fade_len))
        fade_out = min(1.0, (n - 1 - i) / max(1, fade_len))
        pulse = 0.65 + 0.35 * math.sin(2.0 * math.pi * 0.5 * t)
        drone = 0.7 * math.sin(2.0 * math.pi * 55.0 * t) + 0.3 * math.sin(2.0 * math.pi * 82.41 * t)
        buf[i] += amp * fade_in * fade_out * pulse * drone


def write_sfx_track(path: str, total_dur_sec: float, spec):
    n_samples = int(math.ceil(total_dur_sec * SAMPLE_RATE))
    buf = [0.0] * n_samples

    if spec.get("subBed", True):
        add_architectural_bed(buf, total_dur_sec)

    for ct in spec.get("subPulse", []):
        add_sub_pulse(buf, float(ct))
    for wt in spec.get("whooshes", []):
        add_whoosh(buf, float(wt))
    for ch in spec.get("chimes", []):
        if isinstance(ch, dict):
            add_glass_chime(buf, float(ch["t"]), amp=float(ch.get("amp", 0.088)), freqs=tuple(ch.get("freqs", [523.25, 783.99, 1046.5])))
        else:
            add_glass_chime(buf, float(ch))
    for ty in spec.get("typing", []):
        if isinstance(ty, (list, tuple)) and len(ty) >= 3:
            add_typing_clicks(buf, float(ty[0]), float(ty[1]), int(ty[2]))
        elif isinstance(ty, dict):
            add_typing_clicks(buf, float(ty["start"]), float(ty["end"]), int(ty.get("count", 14)))

    # Soft limiter prevent clipping
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        frames = bytearray()
        for s in buf:
            v = math.tanh(s)
            iv = max(-32767, min(32767, int(v * 32767)))
            frames.extend(struct.pack("<hh", iv, iv))
        wf.writeframes(frames)


def master_audio(raw_mp3: str, sfx_wav: str, out_wav: str, outro_pad: float, total_dur_sec: float):
    """Master voiceover (-14 LUFS broadcast chain) and mix layered tactile SFX."""
    af_voice = (
        f"highpass=f=80,"
        f"acompressor=threshold=-18dB:ratio=2.5:attack=10:release=120,"
        f"equalizer=f=3200:width_type=o:width=1.2:g=2,"
        f"loudnorm=I=-14:TP=-1.5:LRA=9,"
        f"apad=pad_dur={outro_pad:.3f},"
        f"atrim=0:{total_dur_sec:.3f}"
    )
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", raw_mp3,
        "-i", sfx_wav,
        "-filter_complex",
        f"[0:a]{af_voice},aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo[v];"
        f"[1:a]aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo[s];"
        f"[v][s]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[out]",
        "-map", "[out]",
        "-ar", str(SAMPLE_RATE),
        "-ac", "2",
        "-c:a", "pcm_s16le",
        out_wav,
    ]
    subprocess.run(cmd, check=True)


def main():
    args = parse_args()
    rate = args.rate.replace("%%", "%")
    if args.text_file:
        text = open(args.text_file, "r", encoding="utf-8").read().strip()
    elif args.text:
        text = args.text.strip()
    else:
        print("Error: pass --text or --text-file", file=sys.stderr)
        sys.exit(2)

    sentences = json.loads(args.sentences_json) if args.sentences_json else None
    os.makedirs(os.path.dirname(os.path.abspath(args.out_audio)), exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(args.out_timings)), exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="vigill_tts_") as td:
        raw_mp3 = os.path.join(td, "voice.mp3")
        sfx_wav = os.path.join(td, "sfx.wav")

        words = asyncio.run(synthesize(text, args.voice, rate, raw_mp3))
        voice_dur = probe_duration_sec(raw_mp3)
        total_dur = round(voice_dur + args.outro_pad, 3)
        cuts = compute_scene_cuts(words, sentences, total_dur)
        spec = resolve_sfx_spec(args.sfx_spec, cuts, total_dur)

        write_sfx_track(sfx_wav, total_dur, spec)
        master_audio(raw_mp3, sfx_wav, args.out_audio, args.outro_pad, total_dur)

    payload = {
        "voice": args.voice,
        "rate": rate,
        "text": text,
        "voiceDurationSec": round(voice_dur, 3),
        "outroPadSec": args.outro_pad,
        "durationSec": total_dur,
        "sceneCuts": cuts,
        "words": words,
    }
    with open(args.out_timings, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print(f"Mastered voiceover v2: {args.out_audio} ({total_dur:.2f}s, voice={voice_dur:.2f}s, words={len(words)}, cuts={cuts})")


if __name__ == "__main__":
    main()
