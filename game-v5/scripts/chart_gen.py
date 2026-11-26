# -*- coding: utf-8 -*-
"""Generate data-driven rhythm charts for newly added BGM and rewrite levels.json.

Pipeline (per new track):
  1. decode mp3 -> mono 16 kHz float32
  2. spectral-flux onset detection + tempo estimation (autocorrelation, octave-resolved)
  3. beat grid with refined phase, per-second energy, four performance sections
  4. deterministic seeded chart generation for easy/normal/hard/challenge
     (same note kinds, phrase semantics and two-finger constraint as the
      existing levels.json charts)
  5. rewrite assets/levels.json (drop removed songs, replace updated songs)
"""
import json
import math
import random
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEVELS = ROOT / "assets" / "levels.json"
TRACKS = ROOT / "assets" / "tracks"
REPORT = ROOT / "chart-gen-report.json"

SONGS = [
    # (track id, new audio file, title, subtitle, artist, theme, douyin beats json, forced bpm)
    ("track03", "C:/Users/Admin1/AppData/Local/hermes/cache/scratch/zsyx-songs/track03_qingyi.mp3",
     "青衣", "古风DJ", "", "garden",
     "C:/Users/Admin1/AppData/Local/hermes/cache/scratch/zsyx-songs/qb_merged.json", None),
    ("track05", "C:/Users/Admin1/AppData/Local/hermes/cache/scratch/zsyx-songs/track05_final.mp3",
     "命途齐天", "《异人之下》原曲", "", "hero", None, 122.5),
]
REMOVE = ["track02"]


def decode_mono16(path: str):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
        capture_output=True, check=True).stdout
    import numpy as np
    data = np.frombuffer(raw, dtype="<f4")
    return data


def spectrogram_flux(x, sr=16000):
    import numpy as np
    nfft, hop = 1024, 256
    frames = int((len(x) - nfft) // hop)
    win = np.hanning(nfft)
    prev = None
    flux = np.zeros(frames)
    prev_mag = np.fft.rfft(x[:nfft] * win).real
    prev_mag_sq = prev_mag ** 2
    for i in range(frames):
        seg = x[i * hop: i * hop + nfft] * win
        mag = np.fft.rfft(seg).real
        diff = mag - prev_mag
        flux[i] = np.maximum(diff, 0.0).sum()
        prev_mag = mag
    times = (np.arange(frames) * hop + nfft // 2) / sr
    return flux, times


def detect_onsets(flux, times, sr=16000, threshold=0.10):
    import numpy as np
    w = 15
    base = np.array([np.median(flux[max(0, i - w): i + w + 1]) for i in range(len(flux))])
    env = np.maximum(flux - base, 0.0)
    peaks = []
    thr = env.max() * threshold
    i = 0
    n = len(env)
    while i < n:
        j = i + 8  # ~128 ms minimum separation
        window = env[i:min(i + 30, n)]
        if window.max() < thr:
            i = j
            continue
        k = int(np.argmax(window)) + i
        peaks.append(times[k])
        i = k + 8
    return peaks


def estimate_tempo(flux, times, min_bpm=60.0, max_bpm=160.0):
    import numpy as np
    env = flux
    n = len(env)
    fps = 16000.0 / 256
    mean = env - env.mean()
    ac = np.correlate(mean, mean, mode="full")[n - 1:]
    def score(bpm):
        lag = fps * 60.0 / bpm
        i = int(round(lag))
        if i <= 0 or i >= n:
            return -1.0
        return ac[i] / (ac[0] + 1e-9)
    cands = []
    for bpm in np.arange(min_bpm, max_bpm + 0.01, 0.25):
        s = score(bpm)
        if s > 0:
            cands.append((s, bpm))
    if not cands:
        return None
    cands.sort(reverse=True)
    s0, b0 = cands[0]
    # octave resolve: compare 0.5x / 2x scores with penalty
    half, double = score(b0 / 2), score(b0 * 2)
    if double > s0 * 1.15:
        b0 *= 2
    elif half > s0 * 1.15:
        b0 /= 2
    return b0


def refine_phase(flux, times, bpm, length_s):
    import numpy as np
    beat = 60.0 / bpm
    fps = 16000.0 / 256
    best_phase, best_score = 0.0, -1
    start_t, end_t = min(4.0, length_s * 0.1), length_s - 2.0
    for phase in np.linspace(0.0, beat, 121):
        grid = np.arange(start_t - phase, end_t - phase, beat)
        if len(grid) < 8:
            continue
        idx = np.clip(np.round(grid * fps).astype(int), 0, len(flux) - 1)
        s = flux[idx].sum()
        if s > best_score:
            best_score, best_phase = s, float(phase)
    return best_phase


def build_beats(phase, bpm, length_s):
    beat = 60.0 / bpm
    first = phase
    while first < 0.35:
        first += beat
    beats = []
    t = first
    while t < length_s - 0.3:
        beats.append(round(t, 3))
        t += beat
    return beats


def per_second_energy(x, sr=16000):
    import numpy as np
    n = int(len(x) / sr)
    vals = []
    for i in range(n):
        seg = x[i * sr: (i + 1) * sr]
        if len(seg) < sr // 2:
            break
        vals.append(float(np.sqrt((seg ** 2).mean())) + 1e-9)
    lo, hi = min(vals), max(vals)
    out = []
    for v in vals:
        norm = 0.3 + 0.7 * (v - lo) / max(hi - lo, 1e-9)
        out.append(round(min(1.0, norm), 3))
    return out


def snap_beats_to_onsets(beats, onsets, tol=0.12):
    """Lock each beat to the nearest measured onset so animation and notes
    follow the actual transients of the music, not a pure synthetic grid.
    Returns (snapped_beats, flags) where flags[i] is True when beat i has a
    real onset within tol and was snapped to it."""
    import numpy as np
    on = np.array(onsets, dtype=float)
    out, flags = [], []
    for b in beats:
        if len(on) == 0:
            out.append(round(b, 3))
            flags.append(False)
            continue
        i = int(np.searchsorted(on, b))
        cands = [on[max(0, i - 1)]]
        if i < len(on):
            cands.append(on[i])
        c = min(cands, key=lambda o: abs(o - b))
        near = abs(c - b) <= tol
        snapped = c if near else b
        if out and snapped < out[-1]:
            snapped = out[-1]  # keep the grid monotonic for stage index lookups
        out.append(round(snapped, 3))
        flags.append(near)
    return out, flags


def build_sections(length_s, energy):
    cuts = [0.0, 0.2, 0.55, 0.8, 1.0]
    labels = ["起势", "入戏", "高潮", "收势"]
    secs = []
    for i in range(4):
        a, b = cuts[i], cuts[i + 1]
        ia, ib = int(a * length_s), int(b * length_s)
        seg = energy[ia: max(ia + 1, ib)]
        secs.append({
            "start": round(a * length_s, 2),
            "end": round(b * length_s, 2),
            "label": labels[i],
            "energy": round(float(sum(seg) / len(seg)), 3),
        })
    return secs


DIFF = {
    # note probability per beat, offbeat probability, hold probability,
    # heavy probability, double probability, phrase range (beats)
    "easy":     dict(p=0.55, off=0.0,  hold=0.18, heavy=0.15, dbl=0.0,  phrase=(4, 5),  seed=11),
    "normal":   dict(p=0.80, off=0.08, hold=0.30, heavy=0.30, dbl=0.0,  phrase=(5, 7),  seed=23),
    "hard":     dict(p=0.95, off=0.14, hold=0.35, heavy=0.40, dbl=0.0,  phrase=(6, 8),  seed=37),
    "challenge": dict(p=0.98, off=0.30, hold=0.40, heavy=0.50, dbl=0.28, phrase=(6, 8), seed=53),
}


def gen_chart(beats, onsets, energy, length_s, difficulty, bpm, snap_flags=None):
    import numpy as np
    cfg = DIFF[difficulty]
    rng = random.Random(f"{length_s:.3f}-{difficulty}-{cfg['seed']}")
    beat = 60.0 / bpm
    n = len(beats)
    onsets_arr = np.array(onsets, dtype=float) if len(onsets) else np.array([])
    if snap_flags is None:
        snap_flags = [True] * n
    start = max(4, min(n - 4, int(2.0 / beat)))
    end = n - max(2, min(n - start - 2, int(1.8 / beat)))
    if end <= start:
        return []

    def nearest_onset(t):
        if not onsets:
            return t
        i = int(np.searchsorted(onsets, t))
        cands = [onsets[max(0, i - 1)]]
        if i < len(onsets):
            cands.append(onsets[i])
        c = min(cands, key=lambda o: abs(o - t))
        return c if abs(c - t) <= 0.08 else t

    notes = []
    p = 0
    last_lane = rng.randrange(4)
    lane_free_at = [0.0] * 4
    hold_end_at = [0.0] * 4
    global_hold_end = 0.0
    phrase_len = rng.randint(*cfg["phrase"])
    phrase_beats = 0

    for i in range(start, end + 1):
        t = beats[i]
        # phrase boundary
        phrase_done = phrase_beats >= phrase_len
        beat_is_last = i == end or phrase_done
        # the closer may ride the snapped beat one beat past the nominal
        # phrase end, so force the final phrase closer back onto the grid
        at_end = min(t, length_s - 1.55)

        active_holds = [j for j in range(4) if hold_end_at[j] > t - 0.05]

        def place(kind, off=0.0, double=False, at=None):
            nonlocal last_lane, p, global_hold_end
            tt = t + off
            if at is None:
                tt = nearest_onset(tt)
            else:
                tt = at
            # two-finger rule: skip if two notes already occupy this instant
            occupied = sum(1 for m in notes if abs(m["t"] - tt) < 0.03)
            if occupied >= 2:
                return False
            # lane selection with clearance
            options = [l for l in range(4) if tt >= max(lane_free_at[l], hold_end_at[l]) + 0.1]
            if not options:
                return False
            lane = options[rng.randrange(len(options))]
            is_hold = kind == "hold"
            dur = 0.0
            if is_hold:
                if tt < global_hold_end - 0.05:
                    kind = "tap"
                    dur = 0.0
                else:
                    dur = min(cfg_hold_dur(rng, beat), beats[min(i + 4, n - 1)] - tt - 0.15)
                    if dur < 0.5:
                        kind = "tap"
                        dur = 0.0
            release = difficulty != "easy" and is_hold
            end_t = round(tt + dur, 3) if dur else round(tt, 3)
            notes.append({"t": round(tt, 3), "end": end_t, "lane": lane, "kind": kind,
                         "release": release, "p": p})
            if is_hold:
                hold_end_at[lane] = tt + dur
                global_hold_end = max(global_hold_end, tt + dur)
            lane_free_at[lane] = tt + 0.3
            last_lane = lane
            return True

        def cfg_hold_dur(r, beat):
            return r.choice([1.5, 2.0, 2.5]) * beat

        did_any = False
        # main on-beat note: only on beats that carry a real onset, so the
        # gameplay rhythm tracks the music's transients; phrase closers fall
        # back to the grid when the ending beat has no strong onset
        snapped = snap_flags[i]
        if beat_is_last:
            # phrase closer: land on the strongest real transient near the
            # phrase end instead of an empty grid beat
            if len(onsets_arr):
                lo = int(np.searchsorted(onsets_arr, at_end - 0.35))
                hi = int(np.searchsorted(onsets_arr, at_end + 0.35))
                cands = onsets_arr[max(0, lo):hi + 1]
                if len(cands):
                    near = cands[min(int(np.argmin(np.abs(cands - at_end))), len(cands) - 1)]
                    place("cheng", off=0.0, at=min(round(float(near), 3), length_s - 1.45))
                else:
                    place("cheng", off=0.0, at=min(t, length_s - 1.45))
            else:
                place("cheng")
            did_any = True
        elif snapped and rng.random() < cfg["p"]:
            r = rng.random()
            if r < cfg["heavy"]:
                place("heavy")
            elif r < cfg["heavy"] + cfg["hold"]:
                place("hold")
            else:
                place("tap")
            did_any = True
        # off-beat extra note (eighth note relative to the song tempo), only
        # when the eighth-note slot itself carries a measured onset
        off_t = t + max(0.12, beat * 0.5)
        off_idx = int(np.searchsorted(onsets, off_t)) if len(onsets) else -1
        off_cands = [onsets[j] for j in range(max(0, off_idx - 1), min(len(onsets), off_idx + 1))]
        off_has_onset = bool(off_cands) and min(abs(o - off_t) for o in off_cands) <= 0.12
        if not beat_is_last and off_has_onset and rng.random() < cfg["off"]:
            place("tap", off=max(0.12, beat * 0.5))
            did_any = True
        # double note on-beat (challenge)
        if not beat_is_last and snapped and cfg["dbl"] and rng.random() < cfg["dbl"]:
            active2 = [j for j in range(4) if hold_end_at[j] > t - 0.05]
            if not active2:
                r2 = rng.random()
                place("heavy" if r2 < 0.5 else "tap", off=0.0)
                did_any = True
        phrase_beats += 1
        if phrase_done:
            p += 1
            phrase_len = rng.randint(*cfg["phrase"])
            phrase_beats = 0

    notes.sort(key=lambda m: (m["t"], m["end"], m["lane"]))
    # drop notes colliding at same t on same lane
    out, seen = [], set()
    for m in notes:
        key = (m["t"], m["lane"])
        if key in seen:
            continue
        seen.add(key)
        out.append(m)
    notes = out
    # resolve >2 simultaneous active notes (holds count as active until their tail)
    rank = {"tap": 0, "heavy": 1, "hold": 2, "cheng": 3}
    changed = True
    while changed:
        changed = False
        for tt in sorted({n["t"] for n in notes}):
            active = [n for n in notes if n["t"] <= tt + 1e-6 and n["end"] >= tt - 1e-6]
            if len(active) <= 2:
                continue
            active.sort(key=lambda n: (rank[n["kind"]], n["t"]))
            cand = active[0]
            if cand["kind"] not in ("tap", "heavy"):
                continue
            notes.remove(cand)
            changed = True
    return notes


def analyze_track(mp3_path, length_hint, beats_json=None, forced_bpm=None):
    x = decode_mono16(mp3_path)
    sr = 16000
    actual = len(x) / sr
    flux, times = spectrogram_flux(x, sr)
    onsets = detect_onsets(flux, times, sr)
    if beats_json:
        import statistics
        btimes = [t / 1000.0 for t in json.loads(Path(beats_json).read_text(encoding="utf-8"))["time"]]
        btimes = [t for t in btimes if t < actual - 0.1]
        pairs = list(zip(btims_fixed := btimes, btimes_fixed := btimes[1:]))
        gaps = statistics.median([b - a for a, b in pairs])
        bpm = round(60.0 / gaps, 2)
        raw_beats = [round(t, 3) for t in btimes]
        beats, _ = snap_beats_to_onsets(raw_beats, onsets, tol=0.12)
        _, snap_flags = snap_beats_to_onsets(raw_beats, onsets, tol=0.09)
        return dict(length=round(actual, 3), bpm=bpm, beats=beats,
                    snap_flags=snap_flags,
                    energy=per_second_energy(x, sr), onsets=onsets)
    bpm = forced_bpm if forced_bpm else estimate_tempo(flux, times)
    if bpm is None:
        raise RuntimeError("tempo estimate failed")
    phase = refine_phase(flux, times, bpm, actual)
    grid_beats = build_beats(phase, bpm, actual)
    beats, _ = snap_beats_to_onsets(grid_beats, onsets, tol=0.12)
    _, snap_flags = snap_beats_to_onsets(grid_beats, onsets, tol=0.09)
    energy = per_second_energy(x, sr)
    return dict(length=round(actual, 3), bpm=round(bpm, 2), beats=beats,
                snap_flags=snap_flags,
                energy=energy, onsets=onsets)


def main():
    levels = json.loads(LEVELS.read_text(encoding="utf-8"))
    by_id = {e["id"]: e for e in levels}
    for rid in REMOVE:
        by_id.pop(rid, None)
    report = []
    for tid, mp3, title, subtitle, artist, theme, beats_json, forced_bpm in SONGS:
        a = analyze_track(mp3, None, beats_json, forced_bpm)
        length, bpm = a["length"], a["bpm"]
        entry = by_id.get(tid, {})
        entry.update({
            "id": tid,
            "title": title,
            "subtitle": subtitle,
            "audio": f"tracks/{tid}.mp3",
            "sourceFile": Path(mp3).name,
            "bpm": bpm,
            "length": length,
            "sourceOffset": 0.0,
            "sourceDuration": length,
            "theme": theme,
            "artist": artist,
            "energy": a["energy"],
            "beats": a["beats"],
            "sections": build_sections(length, a["energy"]),
        })
        charts = {}
        for diff in ("easy", "normal", "hard", "challenge"):
            ch = gen_chart(a["beats"], a["onsets"], a["energy"], length, diff, bpm,
                           snap_flags=a.get("snap_flags"))
            charts[diff] = ch
        entry["charts"] = charts
        by_id[tid] = entry
        shutil.copyfile(mp3, TRACKS / f"{tid}.mp3")
        report.append({
            "id": tid, "title": title, "bpm": bpm, "length": length,
            "beats": len(a["beats"]), "onsets": len(a["onsets"]),
            "snap_ratio": round(sum(a.get("snap_flags", [])) / max(1, len(a["beats"])), 3),
            "notes": {k: len(v) for k, v in charts.items()},
            "sections": entry["sections"],
        })
    # keep original song order minus removed
    kept = [e for e in levels if e["id"] in by_id]
    order = {e["id"]: i for i, e in enumerate(levels)}
    for e in by_id.values():
        if e not in kept:
            kept.append(e)
    kept.sort(key=lambda e: order.get(e["id"], 99))
    LEVELS.write_text(json.dumps(kept, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for rid in REMOVE:
        p = TRACKS / f"{rid}.mp3"
        if p.exists():
            p.unlink()
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
