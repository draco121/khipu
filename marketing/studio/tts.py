#!/usr/bin/env python3
"""Vigill Studio v3 — ElevenLabs Neural Voiceover + Exact Alignment + Tactile SFX + -14 LUFS Mastering.

Generates natural neural speech using the ElevenLabs API
(`POST /v1/text-to-speech/{voice_id}/with-timestamps`, or
`POST /v1/forced-alignment` when aligning pre-generated ElevenLabs MCP audio),
aggregates character-level alignment into exact word timestamps
(`words: [{ word, startMs, endMs }]`), computes sentence-aligned `sceneCuts`,
synthesizes layered procedural tactile SFX, and masters to -14 LUFS (48 kHz stereo WAV).
"""

import argparse
import base64
import json
import math
import os
import random
import re
import struct
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import uuid
import wave

SAMPLE_RATE = 48000
ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1"

# Well-known built-in ElevenLabs voice IDs (also supports passing any raw voice_id or fetching /v1/voices)
DEFAULT_VOICE_ID = "CwhRBWXzGAHq8TQ4Fs17"  # Roger — warm, confident, conversational builder tone
NAMED_VOICE_IDS = {
    "roger": "CwhRBWXzGAHq8TQ4Fs17",
    "george": "JBFqnCBsd6RMkjVDRZzb",
    "adam": "pNInz6obpgDQGcFmaJgB",
    "brian": "nPczCjzI2devNBz1zQrb",
    "daniel": "onwK4e9ZLuTAKqWW03F9",
    "liam": "TX3LPaxmHKxFdv7VOQHJ",
    "charlie": "IKne3meq5aSn9XLyUdCD",
    "sarah": "EXAVITQu4vr4xnSDxMaL",
    "rachel": "21m00Tcm4TlvDq8ikWAM",
}


def parse_args():
    p = argparse.ArgumentParser(
        description="Generate ElevenLabs mastered voiceover + tactile SFX + word timings."
    )
    p.add_argument("--text", help="Voiceover script text.")
    p.add_argument("--text-file", help="Path to UTF-8 text file with script.")
    p.add_argument("--out-audio", required=True, help="Output mastered WAV path.")
    p.add_argument("--out-timings", required=True, help="Output JSON timings path.")
    p.add_argument(
        "--voice",
        default=DEFAULT_VOICE_ID,
        help="ElevenLabs voice_id or voice name (default: Roger CwhRBWXzGAHq8TQ4Fs17).",
    )
    p.add_argument(
        "--model",
        default="eleven_multilingual_v2",
        help="ElevenLabs model_id (default: eleven_multilingual_v2; e.g. eleven_turbo_v2_5).",
    )
    p.add_argument("--stability", type=float, default=0.45, help="ElevenLabs voice_settings.stability (0..1).")
    p.add_argument(
        "--similarity-boost",
        type=float,
        default=0.78,
        help="ElevenLabs voice_settings.similarity_boost (0..1).",
    )
    p.add_argument("--speed", type=float, default=None, help="ElevenLabs voice_settings.speed (0.7..1.2, default 1.06).")
    p.add_argument(
        "--rate",
        default=None,
        help="Optional legacy rate flag (e.g. +6%%) mapped to speed when --speed is omitted.",
    )
    p.add_argument(
        "--input-audio",
        help="Optional pre-generated ElevenLabs MCP audio file; aligns via /v1/forced-alignment instead of TTS.",
    )
    p.add_argument("--outro-pad", type=float, default=1.4, help="Trailing hold seconds for end card.")
    p.add_argument("--sentences-json", help="Optional JSON array of sentence strings for scene alignment.")
    p.add_argument("--sfx-spec", help="Optional JSON string or path defining whooshes/chimes/typing/subBed cues.")
    return p.parse_args()


def load_elevenlabs_api_key() -> str:
    env_key = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    if env_key:
        return env_key

    env_path = os.path.expanduser("~/.vigill/elevenlabs.env")
    if os.path.exists(env_path):
        with open(env_path, "r", encoding="utf-8") as f:
            for raw_line in f:
                line = raw_line.strip()
                if not line or line.startswith("#"):
                    continue
                if line.startswith("export "):
                    line = line[len("export ") :].strip()
                if "=" in line:
                    k, v = line.split("=", 1)
                    if k.strip() == "ELEVENLABS_API_KEY":
                        cleaned = v.strip().strip('"').strip("'").strip()
                        if cleaned:
                            return cleaned

    raise RuntimeError(
        "ELEVENLABS_API_KEY not found in environment or ~/.vigill/elevenlabs.env"
    )


def resolve_speed(speed_arg, rate_arg) -> float:
    if speed_arg is not None:
        return max(0.7, min(1.2, float(speed_arg)))
    if rate_arg:
        cleaned = str(rate_arg).replace("%%", "%").strip()
        m = re.fullmatch(r"([+-]?\d+(?:\.\d+)?)%", cleaned)
        if m:
            pct = float(m.group(1))
            return max(0.7, min(1.2, round(1.0 + pct / 100.0, 3)))
    return 1.06


def resolve_voice_id(voice_arg: str, api_key: str) -> str:
    v = (voice_arg or "").strip()
    if not v:
        return DEFAULT_VOICE_ID
    lower = v.lower()
    if lower in NAMED_VOICE_IDS:
        return NAMED_VOICE_IDS[lower]
    # ElevenLabs voice IDs are ~20 alphanumeric chars
    if re.fullmatch(r"[A-Za-z0-9]{15,40}", v):
        return v

    # Attempt lookup via /v1/voices if a custom voice name was passed
    req = urllib.request.Request(
        f"{ELEVENLABS_BASE_URL}/voices",
        headers={"xi-api-key": api_key, "Accept": "application/json"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        for item in data.get("voices", []):
            if str(item.get("name", "")).strip().lower() == lower:
                return item["voice_id"]
    except Exception:
        pass
    return DEFAULT_VOICE_ID


def aggregate_chars_to_words(alignment: dict) -> list[dict]:
    """Aggregate ElevenLabs character-level alignment into [{ word, startMs, endMs }]."""
    chars = alignment.get("characters") or []
    starts = alignment.get("character_start_times_seconds") or []
    ends = alignment.get("character_end_times_seconds") or []

    n = min(len(chars), len(starts), len(ends))
    words = []
    buf_chars = []
    word_start = None
    word_end = None

    for i in range(n):
        ch = chars[i]
        st = float(starts[i])
        en = float(ends[i])

        if ch.isspace():
            if buf_chars:
                words.append(
                    {
                        "word": "".join(buf_chars),
                        "startMs": round(word_start * 1000.0, 1),
                        "endMs": round(max(word_start, word_end) * 1000.0, 1),
                    }
                )
                buf_chars = []
                word_start = None
                word_end = None
            continue

        if word_start is None:
            word_start = st
        word_end = en
        buf_chars.append(ch)

    if buf_chars and word_start is not None and word_end is not None:
        words.append(
            {
                "word": "".join(buf_chars),
                "startMs": round(word_start * 1000.0, 1),
                "endMs": round(max(word_start, word_end) * 1000.0, 1),
            }
        )
    return words


def synthesize_elevenlabs(
    text: str,
    voice_id: str,
    model_id: str,
    stability: float,
    similarity_boost: float,
    speed: float,
    api_key: str,
    raw_mp3: str,
) -> list[dict]:
    url = f"{ELEVENLABS_BASE_URL}/text-to-speech/{voice_id}/with-timestamps?output_format=mp3_44100_128"
    payload = {
        "text": text,
        "model_id": model_id,
        "voice_settings": {
            "stability": round(max(0.0, min(1.0, stability)), 3),
            "similarity_boost": round(max(0.0, min(1.0, similarity_boost)), 3),
            "speed": round(max(0.7, min(1.2, speed)), 3),
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "xi-api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"ElevenLabs TTS HTTP {e.code}: {err_body}") from e

    audio_b64 = body.get("audio_base64")
    if not audio_b64:
        raise RuntimeError("ElevenLabs /with-timestamps response missing audio_base64")

    with open(raw_mp3, "wb") as f:
        f.write(base64.b64decode(audio_b64))

    alignment = body.get("alignment") or body.get("normalized_alignment") or {}
    words = aggregate_chars_to_words(alignment)
    if not words:
        raise RuntimeError("ElevenLabs /with-timestamps returned empty word alignment")
    return words


def forced_align_elevenlabs(input_audio: str, text: str, api_key: str) -> list[dict]:
    """Obtain exact word timestamps for pre-generated ElevenLabs MCP audio via /v1/forced-alignment."""
    boundary = f"----VigillBoundary{uuid.uuid4().hex}"
    filename = os.path.basename(input_audio)
    with open(input_audio, "rb") as af:
        audio_bytes = af.read()

    ext = os.path.splitext(filename)[1].lower()
    mime = "audio/wav" if ext == ".wav" else "audio/mpeg"

    parts = [
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="text"\r\n\r\n'
            f"{text}\r\n"
        ).encode("utf-8"),
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f"Content-Type: {mime}\r\n\r\n"
        ).encode("utf-8"),
        audio_bytes,
        f"\r\n--{boundary}--\r\n".encode("utf-8"),
    ]
    data = b"".join(parts)

    req = urllib.request.Request(
        f"{ELEVENLABS_BASE_URL}/forced-alignment",
        data=data,
        headers={
            "xi-api-key": api_key,
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"ElevenLabs forced-alignment HTTP {e.code}: {err_body}") from e

    raw_words = body.get("words") or []
    words = []
    for w in raw_words:
        token = str(w.get("text") or w.get("word") or "").strip()
        if not token:
            continue
        start_s = float(w.get("start", 0.0))
        end_s = float(w.get("end", start_s))
        words.append(
            {
                "word": token,
                "startMs": round(start_s * 1000.0, 1),
                "endMs": round(max(start_s, end_s) * 1000.0, 1),
            }
        )
    if not words:
        words = aggregate_chars_to_words(body)
    if not words:
        raise RuntimeError("ElevenLabs forced-alignment returned no words")
    return words


def probe_duration_sec(path: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ],
        text=True,
    ).strip()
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
            with open(raw_spec, "r", encoding="utf-8") as f:
                return json.loads(f.read())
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
        env = math.sin(u * math.pi) ** 1.7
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
            add_glass_chime(
                buf,
                float(ch["t"]),
                amp=float(ch.get("amp", 0.088)),
                freqs=tuple(ch.get("freqs", [523.25, 783.99, 1046.5])),
            )
        else:
            add_glass_chime(buf, float(ch))
    for ty in spec.get("typing", []):
        if isinstance(ty, (list, tuple)) and len(ty) >= 3:
            add_typing_clicks(buf, float(ty[0]), float(ty[1]), int(ty[2]))
        elif isinstance(ty, dict):
            add_typing_clicks(buf, float(ty["start"]), float(ty["end"]), int(ty.get("count", 14)))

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


def master_audio(raw_audio: str, sfx_wav: str, out_wav: str, outro_pad: float, total_dur_sec: float):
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
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        raw_audio,
        "-i",
        sfx_wav,
        "-filter_complex",
        f"[0:a]{af_voice},aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo[v];"
        f"[1:a]aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo[s];"
        f"[v][s]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[out]",
        "-map",
        "[out]",
        "-ar",
        str(SAMPLE_RATE),
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        out_wav,
    ]
    subprocess.run(cmd, check=True)


def main():
    args = parse_args()
    if args.text_file:
        with open(args.text_file, "r", encoding="utf-8") as f:
            text = f.read().strip()
    elif args.text:
        text = args.text.strip()
    else:
        print("Error: pass --text or --text-file", file=sys.stderr)
        sys.exit(2)

    api_key = load_elevenlabs_api_key()
    speed = resolve_speed(args.speed, args.rate)
    voice_id = resolve_voice_id(args.voice, api_key)
    sentences = json.loads(args.sentences_json) if args.sentences_json else None

    os.makedirs(os.path.dirname(os.path.abspath(args.out_audio)), exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(args.out_timings)), exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="vigill_elevenlabs_") as td:
        sfx_wav = os.path.join(td, "sfx.wav")
        if args.input_audio:
            raw_audio = args.input_audio
            words = forced_align_elevenlabs(raw_audio, text, api_key)
        else:
            raw_audio = os.path.join(td, "voice.mp3")
            words = synthesize_elevenlabs(
                text=text,
                voice_id=voice_id,
                model_id=args.model,
                stability=args.stability,
                similarity_boost=args.similarity_boost,
                speed=speed,
                api_key=api_key,
                raw_mp3=raw_audio,
            )

        voice_dur = probe_duration_sec(raw_audio)
        total_dur = round(voice_dur + args.outro_pad, 3)
        cuts = compute_scene_cuts(words, sentences, total_dur)
        spec = resolve_sfx_spec(args.sfx_spec, cuts, total_dur)

        write_sfx_track(sfx_wav, total_dur, spec)
        master_audio(raw_audio, sfx_wav, args.out_audio, args.outro_pad, total_dur)

    payload = {
        "provider": "elevenlabs",
        "voiceId": voice_id,
        "modelId": args.model,
        "stability": args.stability,
        "similarityBoost": args.similarity_boost,
        "speed": speed,
        "text": text,
        "voiceDurationSec": round(voice_dur, 3),
        "outroPadSec": args.outro_pad,
        "durationSec": total_dur,
        "sceneCuts": cuts,
        "words": words,
    }
    with open(args.out_timings, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print(
        f"Mastered ElevenLabs voiceover: {args.out_audio} "
        f"({total_dur:.2f}s, voice={voice_dur:.2f}s, voiceId={voice_id}, "
        f"words={len(words)}, cuts={cuts})"
    )


if __name__ == "__main__":
    main()
