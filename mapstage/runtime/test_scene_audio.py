"""Exercise the actual mixer without TTS, network access or a video encoder."""
import tempfile
from pathlib import Path
import sys
import numpy as np
import soundfile as sf
from scene_audio import mix_scene_audio

sr = 48000
n = sr*10
cues = [
    dict(kind="surf", t0=0, t1=10, gain=.12),
    dict(kind="engine", t0=0, t1=3, pan=[-.85, 0], gain=.17),
    dict(kind="latch", t0=3, t1=3.3, gain=.27),
    dict(kind="hoist", t0=3, t1=7, gain=.14),
    dict(kind="latch", t0=7, t1=7.45, gain=.32),
    dict(kind="engine", t0=7.5, t1=10, pan=[0,.85], gain=.24)
]


def render(mask, items=cues, folder="."):
    output = np.zeros((n, 2), dtype=np.float32)
    mix_scene_audio(output, items, np.full(n, mask), sr, folder)
    assert np.isfinite(output).all() and np.max(np.abs(output)) < 1
    return output


if __name__ == "__main__":
    original = render(0)
    assert np.max(np.abs(original)) > .1
    np.testing.assert_allclose(render(1), original*.3, atol=1e-6)
    np.testing.assert_array_equal(render(0), original)
    for name in ["jet","turbine"]:
        assert np.any(render(0, [dict(kind=name,t0=0,t1=.5)]))
    with tempfile.TemporaryDirectory() as tmp:
        sf.write(Path(tmp)/"local.wav",original[:12000],24000)
        local = dict(kind="wav",t0=2,t1=3,src="local.wav",license="original")
        data = render(0,[local],tmp)
        assert np.any(data) and not data[:sr*2].any() and not data[3*sr:].any()
        try:
            render(0,[dict(local,src="../other.wav")],tmp)
        except ValueError:
            pass
        else:
            raise AssertionError("path escape")
    if "--preview" in sys.argv:
        dest = Path(__file__).resolve().parents[2]/"out"/"scene-review"
        dest.mkdir(exist_ok=True,parents=True)
        sf.write(dest/"dock.wav",original,sr)
    print("scene audio ok")
