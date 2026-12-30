"""Local, deterministic effects. Optional recordings must be user-cleared mono/stereo WAV."""
from pathlib import Path

import numpy as np
from scipy import signal
import soundfile as sf

KINDS = {"surf", "engine", "hoist", "turbine", "jet", "latch", "wav"}


def effect(kind, count, sr, seed):
    t = np.arange(count) / sr
    noise = np.random.default_rng(seed).standard_normal(count)

    def band(lo, hi):
        filt = signal.butter(2, [lo, hi], btype="bandpass", fs=sr, output="sos")
        return signal.sosfilt(filt, noise)

    if kind == "surf":
        wave = band(90, 880) + band(1200, 4700) * .17
        return wave * (.66 + .28*np.sin(t*1.45) + .06*np.cos(t*3.77))
    if kind == "latch":
        return (band(240, 3800) + .3*np.sin(1620*t) + .2*np.cos(3800*t))*np.exp(-t*17)
    pitch = {"engine": 53, "hoist": 187, "turbine": 71, "jet": 113}[kind]
    ramp = np.clip(t/.4, 0, 1)
    cycle = np.cumsum(2*np.pi*pitch*(.87+.13*ramp+.008*np.sin(5*t))/sr)
    motor = sum(np.sin(n*cycle)/n for n in (1, 2, 3, 5, 7))
    if kind == "jet":
        return .18*motor+band(120, 3900)
    if kind == "turbine":
        return (.08*motor+band(110, 730))*(.65+.35*np.cos(3.4*t))
    return .23*motor + band(70, 1500)*.52 + band(1600, 2900)*.05


def mix_scene_audio(mix, cues, speech, sr, directory):
    if not cues:
        return
    for i, cue in enumerate(cues):
        kind = cue["kind"]
        a, b = [round(cue[k]*sr) for k in ("t0", "t1")]
        gain = cue.get("gain", .11)
        left, right = cue.get("pan", [0, 0])
        if (kind not in KINDS or not 0 <= a < b <= len(mix) or
                not 0 <= gain <= .4 or not all(-1 <= v <= 1 for v in [left, right])):
            raise ValueError(f"Invalid sound cue {i}")
        n = b-a
        if kind == "wav":
            root = Path(directory).resolve()
            path = (root / cue["src"]).resolve()
            if not path.is_relative_to(root) or path.suffix.lower() != ".wav" or not cue.get("license"):
                raise ValueError("Use cleared project WAV files only")
            data, hz = sf.read(path, always_2d=True, frames=int(n*sf.info(path).samplerate/sr)+2)
            mono = signal.resample_poly(data.mean(axis=1), sr, hz)[:n]
            mono = np.pad(mono, (0, n-len(mono)))
        else:
            mono = effect(kind, n, sr, i)
        edge = min(n//2, int(sr*(.004 if kind == "latch" else .14)))
        if edge:
            fade = np.sin(np.linspace(0, np.pi/2, edge))**2
            mono[:edge] *= fade
            mono[-edge:] *= fade[::-1]
        mono *= gain/max(1e-6, np.max(np.abs(mono)))
        mono *= (1-.7*np.clip(speech[a:b], 0, 1))
        angle = (1+np.linspace(left, right, n))*np.pi/4
        mix[a:b, 0] += mono*np.cos(angle)
        mix[a:b, 1] += mono*np.sin(angle)
