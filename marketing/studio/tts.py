#!/usr/bin/env python3
"""Vigill Studio — Free Neural Voiceover + Broadcast Mastering + Scene SFX.

Generates natural neural speech using edge-tts (free, zero API key) with exact
WordBoundary millisecond timestamps, computes sentence-aligned scene cuts,
synthesizes subtle damped sub-pulses at cuts, and masters audio to -14 LUFS.
"""

import argparse
import asyncio
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
import wave

import edge_tts

SAMPLE_RATE = 48000


def parse_args():
    p = argparse.ArgumentParser(description="Generate mastered voiceover + word timings.")
    p.add_argument("--text", help="Voiceover script text.")
    p.add_argument("--text-file", help="Path to UTF-8 text file with script.")
    p.add_argument("--out-audio", required=True, help="Output mastered WAV path.")
    p.add_argument("--out-timings", required=True, help="Output JSON timings path.")
    p.add_argument("--voice", default="en-US-AndrewMultilingualNeural", help="edge-tts voice name.")
    p.add_argument("--rate", default="+5%", help="Speech rate adjustment (e.g. +5%%, +0%%).")
    p.add_argument("--outro-pad", type=float, default=1.4, help="Trailing hold seconds for end card.")
    p.add_argument("--sentences-json", help="Optional JSON array of sentence strings for scene alignment.")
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
    """Map spoken sentences to scene start timestamps (seconds) using word alignment."""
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
            # Advance cursor roughly past first sentence length
            cursor = min(len(words) - 1, max(0, len(tokens) - 2))
            continue
        # Find first 2-token match at or after cursor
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
            t_sec = max(cuts[-1] + 1.2, words[found]["startMs"] / 1000.0 - 0.08)
            cuts.append(round(t_sec, 3))
            cursor = found + max(1, len(tokens) - 2)
        else:
            frac = s_idx / len(sentences)
            cuts.append(round(max(cuts[-1] + 1.2, frac * (total_dur_sec - 1.4)), 3))
    return cuts


def write_sfx_track(path: str, total_dur_sec: float, cut_times):
    """Synthesize subtle -24 dB damped sine sub-pulses (90Hz -> 55Hz) at scene cuts."""
    n_samples = int(math.ceil(total_dur_sec * SAMPLE_RATE))
    buf = [0.0] * n_samples
    amp = 0.063  # ~ -24 dBFS peak
    pulse_dur = 0.19

    for ct in cut_times[1:]:
        start = int(ct * SAMPLE_RATE)
        length = int(pulse_dur * SAMPLE_RATE)
        phase = 0.0
        for i in range(length):
            idx = start + i
            if idx >= n_samples:
                break
            u = i / SAMPLE_RATE
            freq = 90.0 - (35.0 * (u / pulse_dur))
            phase += 2.0 * math.pi * freq / SAMPLE_RATE
            env = math.sin(min(1.0, u / 0.008) * (math.pi / 2.0)) * math.exp(-u * 18.0)
            buf[idx] += amp * env * math.sin(phase)

    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        frames = bytearray()
        for s in buf:
            v = max(-32767, min(32767, int(s * 32767)))
            frames.extend(struct.pack("<hh", v, v))
        wf.writeframes(frames)


def master_audio(raw_mp3: str, sfx_wav: str, out_wav: str, outro_pad: float, total_dur_sec: float):
    """Master voiceover (-14 LUFS broadcast chain) and mix subtle transition SFX."""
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
        f"[v][s]amix=inputs=2:duration=first:normalize=0[out]",
        "-map", "[out]",
        "-ar", str(SAMPLE_RATE),
        "-ac", "2",
        "-c:a", "pcm_s16le",
        out_wav,
    ]
    subprocess.run(cmd, check=True)


def main():
    args = parse_args()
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

        words = asyncio.run(synthesize(text, args.voice, args.rate, raw_mp3))
        voice_dur = probe_duration_sec(raw_mp3)
        total_dur = round(voice_dur + args.outro_pad, 3)
        cuts = compute_scene_cuts(words, sentences, total_dur)

        write_sfx_track(sfx_wav, total_dur, cuts)
        master_audio(raw_mp3, sfx_wav, args.out_audio, args.outro_pad, total_dur)

    payload = {
        "voice": args.voice,
        "rate": args.rate,
        "text": text,
        "voiceDurationSec": round(voice_dur, 3),
        "outroPadSec": args.outro_pad,
        "durationSec": total_dur,
        "sceneCuts": cuts,
        "words": words,
    }
    with open(args.out_timings, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print(f"Mastered voiceover: {args.out_audio} ({total_dur:.2f}s, voice={voice_dur:.2f}s, words={len(words)}, cuts={cuts})")


if __name__ == "__main__":
    main()
