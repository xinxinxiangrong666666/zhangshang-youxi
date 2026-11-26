#!/usr/bin/env python3
"""Prepare seven short game tracks and onset-aligned four-lane charts.

Dependencies: ffmpeg, ffprobe, NumPy and SciPy. Input files are read from the
BGM directory adjacent to game-v4. Run with Python from any working directory.
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage, signal

PROJECT = Path(__file__).resolve().parents[1]
SOURCE_DIR = PROJECT.parent / "BGM"
OUTPUT_DIR = PROJECT / "assets" / "tracks"
ASSET_PATH = PROJECT / "assets" / "levels.json"
ANALYSIS_PATH = PROJECT / "docs" / "bgm-analysis.json"
REPORT_PATH = PROJECT / "docs" / "bgm-analysis.md"
FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")
SAMPLE_RATE = 11025
HOP = 220
WINDOW = 1024
CLIP_LENGTH = 96.0

TRACKS = [
    ("01_扶贫小曲-情字难-魏楚沅HIFI版.mp3", "情字难", "魏楚沅 HIFI版", "魏楚沅", "moon"),
    ("02_半壶纱-DJ版.mp3", "半壶纱", "DJ版", "", "neon"),
    ("03_青衣-可楼.mp3", "青衣", "可楼", "可楼", "garden"),
    ("04_游京.mp3", "游京", "", "", "city"),
    ("05_与天齐-倪浩毅.mp3", "与天齐", "倪浩毅", "倪浩毅", "hero"),
    ("06_须尽欢.mp3", "须尽欢", "", "", "festival"),
    ("07_八千里路明月照.mp3", "八千里路明月照", "", "", "journey"),
]


def command(args: list[str], *, capture: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(args, check=True, stdout=subprocess.PIPE if capture else None,
                          stderr=subprocess.PIPE, stdin=subprocess.DEVNULL)


def probe(path: Path) -> dict:
    result = command([FFPROBE, "-v", "error", "-show_format", "-show_streams",
                      "-of", "json", str(path)])
    return json.loads(result.stdout.decode("utf-8"))


def decode(path: Path, duration: float | None = None) -> np.ndarray:
    args = [FFMPEG, "-v", "error", "-i", str(path)]
    if duration is not None:
        args += ["-t", f"{duration:.3f}"]
    args += ["-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "pipe:1"]
    data = command(args).stdout
    samples = np.frombuffer(data, dtype="<f4")
    if not len(samples):
        raise ValueError(f"No audio samples in {path}")
    return samples


def features(samples: np.ndarray) -> dict:
    frequencies, times, spectrum = signal.stft(
        samples, fs=SAMPLE_RATE, nperseg=WINDOW, noverlap=WINDOW-HOP,
        boundary="zeros", padded=True,
    )
    band = (frequencies >= 45) & (frequencies <= 5000)
    magnitude = np.abs(spectrum[band]).astype(np.float32)
    compressed = np.log1p(magnitude * 200.0)
    changes = np.diff(compressed, axis=1, prepend=compressed[:, :1])
    flux = np.maximum(changes, 0).mean(axis=0)
    baseline = ndimage.median_filter(flux, size=25, mode="nearest")
    novelty = np.maximum(flux - baseline * 0.82, 0)
    threshold = float(np.percentile(novelty, 42))
    peaks, _ = signal.find_peaks(novelty, height=threshold,
                                  distance=round(0.12 * SAMPLE_RATE / HOP))
    scale = max(float(np.percentile(novelty[peaks], 95)) if len(peaks) else 0, 1e-8)
    strength = np.clip(novelty[peaks] / scale, 0, 1)
    sample_energy = ndimage.uniform_filter1d(samples * samples, size=SAMPLE_RATE,
                                              mode="nearest")
    frame_samples = np.minimum((times * SAMPLE_RATE).astype(int), len(samples)-1)
    rms = np.sqrt(np.maximum(sample_energy[frame_samples], 0.0))
    return {"times": times, "novelty": novelty, "peaks": peaks,
            "strength": strength, "rms": rms}


def find_cycle(samples: np.ndarray) -> dict:
    """Find an exact/near-exact recurring 10 s waveform in the first 300 s."""
    reduced = signal.resample_poly(samples, 1, 8).astype(np.float64)
    rate = SAMPLE_RATE / 8
    reference_start = int(20 * rate)
    reference_length = int(10 * rate)
    reference = reduced[reference_start:reference_start+reference_length].copy()
    reference -= reference.mean()
    if len(reference) < reference_length:
        return {"detected": False, "method": "waveform correlation"}
    numerator = signal.fftconvolve(reduced, reference[::-1], mode="valid")
    sums = np.cumsum(np.r_[0.0, reduced])
    sums2 = np.cumsum(np.r_[0.0, reduced * reduced])
    power = sums2[reference_length:] - sums2[:-reference_length]
    power -= (sums[reference_length:] - sums[:-reference_length]) ** 2 / reference_length
    denominator = np.sqrt(np.maximum(power, 1e-12) * np.dot(reference, reference))
    correlation = numerator / denominator
    first = int((20 + 80) * rate)
    last = min(int((20 + 280) * rate), len(correlation))
    if first >= last:
        return {"detected": False, "method": "waveform correlation"}
    index = first + int(np.argmax(correlation[first:last]))
    score = float(correlation[index])
    result = {"detected": score >= 0.70, "method": "10-second waveform correlation",
              "referenceStart": 20.0, "correlation": round(score, 3)}
    if result["detected"]:
        result["period"] = round(index / rate - 20, 3)
    return result


def choose_excerpt(audio_features: dict, duration: float, cycle: dict | None) -> tuple[float, dict]:
    times = audio_features["times"]
    available = min(duration, float(times[-1]))
    if cycle and cycle.get("detected") and cycle["period"] >= CLIP_LENGTH:
        available = min(available, cycle["period"])
    last_start = max(0, int(math.floor(available - CLIP_LENGTH)))
    peaks = audio_features["peaks"]
    peak_times = times[peaks]
    peak_strength = audio_features["strength"]
    rms = audio_features["rms"]
    candidates = []
    for start in range(last_start + 1):
        mask = (times >= start) & (times < start + CLIP_LENGTH)
        selected_rms = rms[mask]
        peak_mask = (peak_times >= start) & (peak_times < start + CLIP_LENGTH)
        mean_rms = float(np.sqrt(np.mean(selected_rms ** 2)))
        active = float(np.mean(selected_rms > 0.012))
        density = float(np.sum(peak_strength[peak_mask])) / CLIP_LENGTH
        variability = float(np.std(selected_rms))
        tail = rms[(times >= start + CLIP_LENGTH - 2) & (times < start + CLIP_LENGTH)]
        tail_rms = float(np.sqrt(np.mean(tail ** 2))) if len(tail) else 0.0
        tail_activity = min(1.0, tail_rms / max(0.65 * mean_rms, 1e-8))
        # Favors sustained level and rhythmic activity, while retaining dynamics
        # and avoiding a silent source ending before the playable fade-out.
        score = (0.55 * np.log1p(mean_rms * 20) + 0.25 * np.log1p(density)
                 + 0.12 * active + 0.08 * np.log1p(variability * 20)
                 - 0.16 * (1 - tail_activity))
        candidates.append((float(score), start, mean_rms, density, active, tail_rms))
    if not candidates:
        raise ValueError("Source is shorter than the requested excerpt")
    score, start, rms_value, density, active, tail_rms = max(candidates)
    scores = np.array([entry[0] for entry in candidates])
    separation = max(0.0, (score - float(np.median(scores))) / max(float(np.std(scores)), 1e-9))
    return float(start), {"score": round(score, 4), "rms": round(rms_value, 4),
                          "tailRms": round(tail_rms, 4),
                          "selectionConfidence": round(1.0 - math.exp(-separation), 3),
                          "confidenceMethod": "score separation from median in standard deviations, mapped to 0..1",
                          "weightedOnsetsPerSecond": round(density, 3),
                          "activeFraction": round(active, 3),
                          "searchEnd": round(available, 3),
                          "candidateWindows": len(candidates)}


def loudnorm_json(stderr: bytes) -> dict:
    text = stderr.decode("utf-8", errors="replace").replace("\r", "")
    start = text.rfind("{\n")
    end = text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("FFmpeg did not return loudness analysis: " + text[-2000:])
    return json.loads(text[start:end+1])


def render(source: Path, destination: Path, offset: float) -> tuple[dict, dict]:
    fade = f"afade=t=out:st={CLIP_LENGTH-1:.3f}:d=1"
    common = [FFMPEG, "-hide_banner", "-nostdin", "-ss", f"{offset:.3f}",
              "-t", f"{CLIP_LENGTH:.3f}", "-i", str(source), "-vn"]
    analysis = command(common + ["-af", fade + ",loudnorm=I=-17:TP=-3:LRA=11:print_format=json",
                                 "-f", "null", "-"])
    measured = loudnorm_json(analysis.stderr)
    # Delay-compensated limiting preserves onset alignment while protecting peaks.
    gain = -17.0 - float(measured["input_i"])
    for attempt in range(3):
        filters = f"volume={gain:.4f}dB,alimiter=limit=0.70794578:level=0:latency=1," + fade
        command(common + ["-af", filters, "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame",
                          "-b:a", "160k", "-y", str(destination)])
        encoded_analysis = command([FFMPEG, "-hide_banner", "-nostdin", "-i", str(destination),
                                    "-af", "loudnorm=I=-17:TP=-3:LRA=11:print_format=json",
                                    "-f", "null", "-"])
        output_loudness = loudnorm_json(encoded_analysis.stderr)
        error = -17.0 - float(output_loudness["input_i"])
        if abs(error) <= 0.25 or attempt == 2:
            break
        gain += error
    return {"normalization_type": "measured gain and delay-compensated limiter",
            "gainDB": round(gain, 3)}, output_loudness


def estimate_tempo(feat: dict) -> tuple[float, float, list[float]]:
    frame_rate = SAMPLE_RATE / HOP
    envelope = feat["novelty"].astype(np.float64)
    envelope -= envelope.mean()
    autocorr = signal.fftconvolve(envelope, envelope[::-1], mode="full")[len(envelope)-1:]
    autocorr /= max(autocorr[0], 1e-9)
    minimum = int(frame_rate * 60 / 180)
    maximum = int(frame_rate * 60 / 70)
    options = []
    for lag in range(minimum, maximum + 1):
        bpm = 60 * frame_rate / lag
        score = autocorr[lag]
        if 2 * lag < len(autocorr):
            score += 0.45 * autocorr[2 * lag]
        if 3 * lag < len(autocorr):
            score += 0.20 * autocorr[3 * lag]
        score += 0.12 * autocorr[max(1, lag // 2)]
        score *= math.exp(-0.5 * (math.log(bpm / 115) / 0.52) ** 2)
        options.append((score, lag))
    score, lag = max(options)
    coarse_bpm = 60 * frame_rate / lag
    peak_times = feat["times"][feat["peaks"]]
    weights = feat["strength"].astype(np.float64)
    # Refine the coarse integer-frame autocorrelation estimate against the
    # complete excerpt. Otherwise rounding one frame can cause seconds of drift.
    tempo_candidates = np.linspace(coarse_bpm * 0.97, coarse_bpm * 1.03, 1201)
    phase_vectors = np.exp(2j * np.pi * np.outer(tempo_candidates / 60, peak_times)) @ weights
    coherence = np.abs(phase_vectors) / max(float(weights.sum()), 1e-9)
    best = int(np.argmax(coherence))
    bpm = float(tempo_candidates[best])
    period = 60 / bpm
    phase = (np.angle(phase_vectors[best]) % (2 * np.pi)) * period / (2 * np.pi)
    grid = np.arange(phase, feat["times"][-1], period)
    beats = []
    for point in grid:
        i = int(np.searchsorted(peak_times, point))
        candidates = [j for j in (i-1, i) if 0 <= j < len(peak_times)]
        if candidates:
            j = min(candidates, key=lambda k: abs(peak_times[k]-point))
            if abs(peak_times[j]-point) <= min(0.13, period * 0.26):
                t = round(float(peak_times[j]), 3)
                if not beats or t > beats[-1]:
                    beats.append(t)
    confidence = min(1.0, max(0.0, float(score)))
    return round(bpm, 2), round(confidence, 3), beats


def energy_series(feat: dict, length: float) -> list[dict]:
    times = feat["times"]
    rms = feat["rms"]
    scale = max(float(np.percentile(rms, 95)), 1e-8)
    result = []
    for second in range(math.ceil(length)):
        selection = rms[(times >= second) & (times < second + 1)]
        value = float(np.sqrt(np.mean(selection ** 2))) if len(selection) else 0
        result.append({"t": float(second), "v": round(min(1.0, value / scale), 3)})
    return result


def sections(energy: list[dict], length: float) -> list[dict]:
    # Locate the strongest sustained 24-second passage and use it as the peak.
    peak_length = min(24, int(length * 0.25))
    possible_starts = range(int(length * 0.27), int(length - peak_length - 12) + 1)
    peak_start = max(possible_starts, key=lambda start: np.mean([
        item["v"] for item in energy if start <= item["t"] < start + peak_length
    ]))
    edges = [0.0, round(min(length * 0.2, peak_start - 6), 3),
             float(peak_start), float(peak_start + peak_length), length]
    labels = ["起势", "入戏", "高潮", "收势"]
    result = []
    for start, end, label in zip(edges[:-1], edges[1:], labels):
        values = [e["v"] for e in energy if start <= e["t"] < end]
        result.append({"start": start, "end": end, "label": label,
                       "energy": round(float(np.mean(values)), 3) if values else 0.0})
    return result


def select_onsets(onsets: list[dict], level: str, length: float, beats: list[float]) -> list[dict]:
    periods = {"easy": 0.74, "normal": 0.47, "hard": 0.36, "challenge": 0.32}
    period = periods[level]
    playable = [event for event in onsets if 2.0 <= event["t"] < length - 1.5]
    if not playable:
        raise ValueError("No playable onsets detected")
    if level == "easy":
        # Prefer onset-snapped quarter beats around a steady 1.3 notes/s.
        by_time = {item["t"]: item for item in playable}
        playable_beats = [by_time[t] for t in beats if t in by_time]
        chosen = []
        beat_index = 0
        for cursor in np.arange(2.2, length - 1.5, period):
            while beat_index + 1 < len(playable_beats) and playable_beats[beat_index+1]["t"] < cursor:
                beat_index += 1
            nearby = playable_beats[beat_index:beat_index+2]
            if not nearby:
                continue
            item = min(nearby, key=lambda event: abs(event["t"]-cursor))
            if (abs(item["t"]-cursor) <= 0.4
                    and (not chosen or item["t"] - chosen[-1]["t"] >= 0.30)):
                chosen.append(item)
        return chosen
    selected = []
    cursor = 2.0
    index = 0
    while cursor < length - 1.5:
        boundary = min(cursor + period, length - 1.5)
        window = []
        while index < len(playable) and playable[index]["t"] < boundary:
            if playable[index]["t"] >= cursor:
                window.append(playable[index])
            index += 1
        if window:
            center = cursor + period * 0.5
            event = max(window, key=lambda item: item["strength"] - 0.15 * abs(item["t"]-center) / period)
            if not selected or event["t"] - selected[-1]["t"] >= 0.15:
                selected.append(event)
        cursor = boundary
    # Sparse recordings can leave empty windows. Fill from real detections while
    # preserving a minimum gap, until the normal chart meets its target density.
    minimum = math.ceil(1.65 * (length - 3.5)) if level == "normal" else 0
    if len(selected) < minimum:
        used = {item["t"] for item in selected}
        for event in sorted(playable, key=lambda item: item["strength"], reverse=True):
            if event["t"] not in used and all(abs(event["t"]-item["t"]) >= 0.16 for item in selected):
                selected.append(event)
                used.add(event["t"])
                if len(selected) >= minimum:
                    break
        selected.sort(key=lambda item: item["t"])
    return selected


def make_chart(onsets: list[dict], level: str, length: float, bpm: float,
               beats: list[float], track_index: int) -> list[dict]:
    selected = select_onsets(onsets, level, length, beats)
    if not selected:
        raise ValueError(f"No notes for {level}")
    phrase_length = max(4.2, min(6.8, 8 * 60 / bpm))
    # Group by actual note sequence so silent passages cannot create empty phrases.
    phrases = []
    group = []
    group_start = selected[0]["t"]
    for item in selected:
        if group and item["t"] - group_start >= phrase_length:
            phrases.append(group)
            group = []
            group_start = item["t"]
        group.append(item)
    if group:
        phrases.append(group)

    notes = []
    lane_free = [-10.0] * 4
    hold_end = -10.0
    last_chord = -10.0
    patterns = [[0, 1, 2, 3], [0, 2, 3, 1], [1, 0, 3, 2], [2, 1, 3, 0],
                [0, 3, 1, 2], [3, 1, 0, 2], [1, 3, 0, 2]]
    pattern = patterns[track_index]
    note_number = 0
    for phrase_number, group in enumerate(phrases):
        for position, item in enumerate(group):
            t = item["t"]
            choices = [pattern[(note_number + step) % 4] for step in range(4)]
            available = [lane for lane in choices if lane_free[lane] <= t - 0.15 + 1e-8]
            if not available:
                continue
            lane = available[0]
            last_in_phrase = position == len(group)-1
            kind = "cheng" if last_in_phrase else ("heavy" if item["strength"] >= 0.82 else "tap")
            end = t
            # A hold is kept clear of phrase endings, chords and all other holds.
            if (not last_in_phrase and position == max(1, len(group)//3)
                    and t >= hold_end + 0.2 and t < length - 3.0):
                desired = t + min(0.9, max(0.55, 1.4 * 60 / bpm))
                available_ends = [event["t"] for event in onsets if t+0.5 <= event["t"] <= min(t+1.15, length-1.6)]
                if available_ends:
                    end = min(available_ends, key=lambda x: abs(x-desired))
                    kind = "hold"
                    hold_end = end
            primary = {"t": t, "end": end, "lane": lane, "kind": kind,
                       "release": kind == "hold" and level != "easy", "p": phrase_number}
            notes.append(primary)
            lane_free[lane] = end
            if (level in {"hard", "challenge"} and kind not in {"hold", "cheng"}
                    and t >= hold_end + 0.15 and t - last_chord >= (2.0 if level == "hard" else 1.1)
                    and item["strength"] >= (0.75 if level == "hard" else 0.66)):
                secondary = [candidate for candidate in available if candidate != lane]
                if secondary:
                    other_lane = secondary[0]
                    notes.append({"t": t, "end": t, "lane": other_lane, "kind": "heavy",
                                  "release": False, "p": phrase_number})
                    lane_free[other_lane] = t
                    last_chord = t
            note_number += 1
    return sorted(notes, key=lambda item: (item["t"], item["lane"]))


def validate(level: dict, audit: dict) -> None:
    assert 88 <= level["length"] <= 104
    assert len(level["beats"]) > 30, (level["id"], "insufficient beats")
    onsets = {event["t"] for event in audit["onsets"]}
    for difficulty, notes in level["charts"].items():
        assert notes == sorted(notes, key=lambda n: (n["t"], n["lane"]))
        assert any(n["kind"] == "hold" for n in notes), (level["id"], difficulty)
        phrases = {n["p"] for n in notes}
        assert len(phrases) > 5 and phrases == set(range(max(phrases) + 1))
        assert all(any(n["kind"] == "cheng" and n["p"] == phrase for n in notes) for phrase in phrases)
        assert all(2 <= n["t"] < level["length"] - 1.5 and n["t"] in onsets for n in notes)
        if difficulty == "normal":
            assert 1.6 <= len(notes) / (level["length"] - 3.5) <= 2.5, (level["id"], difficulty, len(notes))
        if difficulty == "challenge":
            assert len(notes) / (level["length"] - 3.5) <= 4.8
        for lane in range(4):
            lane_notes = [n for n in notes if n["lane"] == lane]
            for previous, current in zip(lane_notes, lane_notes[1:]):
                assert current["t"] - previous["end"] >= 0.149, (level["id"], difficulty, previous, current)
        for t in {n["t"] for n in notes}:
            active = sum(n["t"] == t or (n["kind"] == "hold" and n["t"] < t < n["end"]) for n in notes)
            assert active <= 2, (level["id"], difficulty, t, active)


def main() -> None:
    if not FFMPEG or not FFPROBE:
        raise RuntimeError("Both ffmpeg and ffprobe must be on PATH")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    ANALYSIS_PATH.parent.mkdir(parents=True, exist_ok=True)
    levels = []
    audits = []
    for index, (filename, title, subtitle, artist, theme) in enumerate(TRACKS):
        track_id = f"track{index+1:02d}"
        source = SOURCE_DIR / filename
        if not source.is_file():
            raise FileNotFoundError(source)
        source_info = probe(source)
        source_duration = float(source_info["format"]["duration"])
        loop = source_duration > 600
        source_samples = decode(source, min(source_duration, 300.0))
        source_feat = features(source_samples)
        cycle = find_cycle(source_samples) if loop else None
        offset, selection = choose_excerpt(source_feat, source_duration, cycle)
        output = OUTPUT_DIR / f"{track_id}.mp3"
        render_loudness, measured_output = render(source, output, offset)
        output_samples = decode(output)
        output_feat = features(output_samples)
        actual_length = round(len(output_samples) / SAMPLE_RATE, 3)
        if abs(actual_length - CLIP_LENGTH) > 0.06:
            raise ValueError(f"Unexpected decoded output duration: {track_id} {actual_length}")
        bpm, confidence, beats = estimate_tempo(output_feat)
        onsets = [{"t": round(float(output_feat["times"][peak]), 3),
                   "strength": round(float(strength), 3)}
                  for peak, strength in zip(output_feat["peaks"], output_feat["strength"])
                  if output_feat["times"][peak] < actual_length]
        energies = energy_series(output_feat, actual_length)
        level = {"id": track_id, "title": title, "subtitle": subtitle,
                 "audio": f"tracks/{track_id}.mp3", "sourceFile": filename,
                 "bpm": bpm, "length": actual_length, "sourceOffset": offset,
                 "sourceDuration": round(source_duration, 3), "theme": theme,
                 "artist": artist, "energy": energies, "beats": beats,
                 "sections": sections(energies, actual_length), "charts": {}}
        for difficulty in ("easy", "normal", "hard", "challenge"):
            level["charts"][difficulty] = make_chart(onsets, difficulty, actual_length, bpm, beats, index)
        output_info = probe(output)
        audit = {"id": track_id, "title": title, "sourceFile": filename,
                 "sourceDuration": round(source_duration, 3), "sourceOffset": offset,
                 "sourceEnd": round(offset + actual_length, 3), "excerptDuration": actual_length,
                 "loopSource": loop, "loopDetection": cycle, "windowSelection": selection,
                 "bpm": bpm, "tempoConfidence": confidence,
                 "tempoMethod": "spectral-flux autocorrelation with harmonics and onset-snapped beat phase",
                 "onsetMethod": "positive log-spectral flux, adaptive median baseline and peak picking on encoded audio",
                 "onsetSampleRate": SAMPLE_RATE, "onsetWindow": WINDOW, "onsetHop": HOP,
                 "onsets": onsets, "beats": beats,
                 "loudness": {"integratedLUFS": float(measured_output["input_i"]),
                              "truePeakDBTP": float(measured_output["input_tp"]),
                              "normalizationType": render_loudness.get("normalization_type")},
                 "outputBytes": output.stat().st_size,
                 "outputFormat": {"codec": "mp3", "sampleRate": 44100, "channels": 2,
                                  "bitrate": int(output_info["streams"][0]["bit_rate"])},
                 "chartCounts": {name: len(notes) for name, notes in level["charts"].items()}}
        validate(level, audit)
        if audit["loudness"]["truePeakDBTP"] > -2.0:
            raise ValueError(f"True peak exceeds -2 dBTP: {track_id}")
        levels.append(level)
        audits.append(audit)
        print(f"{track_id} {title}: start={offset:.3f}s duration={actual_length:.3f}s "
              f"BPM={bpm:.2f} onsets={len(onsets)} charts={audit['chartCounts']} "
              f"loudness={audit['loudness']} bytes={audit['outputBytes']} loop={cycle}", flush=True)
    ASSET_PATH.write_text(json.dumps(levels, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    analysis = {"method": "Measured spectral onsets and loudness on each rendered excerpt",
                "excerptLength": CLIP_LENGTH, "tracks": audits}
    ANALYSIS_PATH.write_text(json.dumps(analysis, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    rows = ["# 音频与谱面分析", "", "七首源音频各选取 96 秒片段。依据源音频响度、起音密度与动态范围评分；长循环文件只扫描前 300 秒，并用波形相关性尝试识别循环周期。", "",
            "谱面时间来自最终 MP3 解码后的短时傅里叶正向频谱通量峰值。节拍速度由通量自相关估计，拍点吸附附近实测起音。准确度会受混音、弱起音与半速/倍速节奏歧义影响。", "",
            "归一化以 -17 LUFS、-3 dBTP 为目标，末尾淡出 1 秒。下表响度与真峰值为重新解码成品后的测量。", "",
            "| 歌曲 | 源片段起点 | 片段 | BPM | 置信度 | LUFS | dBTP | 简单/普通/困难/挑战 | 字节 |",
            "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |"]
    for audit in audits:
        counts = "/".join(str(audit["chartCounts"][k]) for k in ("easy", "normal", "hard", "challenge"))
        rows.append(f"| {audit['title']} | {audit['sourceOffset']:.3f}s | {audit['excerptDuration']:.3f}s | {audit['bpm']:.2f} | {audit['tempoConfidence']:.3f} | {audit['loudness']['integratedLUFS']:.2f} | {audit['loudness']['truePeakDBTP']:.2f} | {counts} | {audit['outputBytes']} |")
    rows += ["", "BPM 置信度为归一化自相关与谐波加权分数，属于算法指标。onsets、beat、片段起止、循环识别和响度详情见 bgm-analysis.json。", ""]
    REPORT_PATH.write_text("\n".join(rows), encoding="utf-8")
    print(f"Wrote {len(levels)} levels, {ASSET_PATH}, {ANALYSIS_PATH}, {REPORT_PATH}", flush=True)


if __name__ == "__main__":
    main()
