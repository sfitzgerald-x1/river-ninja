#!/usr/bin/env python3
"""Makes public/sfx/first.bin, first.json and CREDITS.txt from the raw packs.

    python3 make.py <raw folder> <public/sfx>

Needs numpy and an ffmpeg with libmp3lame. The same input gives the same bytes (with the same ffmpeg).
Nothing is written if a take breaks a bound (exit 1). TABLE must agree with src/audio/sounds.ts.
"""
import json
import math
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

import numpy as np

SR = 44100
BITRATE = "80k"
PEAK = -3.0  # dBFS, of the decoded file
OFF = 1.0  # dB, how far the level may be off
QUIET_START = 0.005  # s
LONGEST = 0.6  # s
ALL = 600_000  # bytes
SILENCE = 10 ** (-50 / 20)  # the game looks for the start with the same threshold

# folder: title, author, address
PACKS = {
    "kenney-rpg": ("50 RPG sound effects", "Kenney", "https://opengameart.org/content/50-rpg-sound-effects"),
    "rubberduck-100": ("100 CC0 SFX", "rubberduck", "https://opengameart.org/content/100-cc0-sfx"),
    "fantozzi-steps": ("Fantozzi's Footsteps (Grass/Sand & Stone)", "Fantozzi (submitted by qubodup)", "https://opengameart.org/content/fantozzis-footsteps-grasssand-stone"),
    "artisticdude-swishes": ("Swishes Sound Pack", "artisticdude", "https://opengameart.org/content/swishes-sound-pack"),
    "qubodup-swoshes": ("Swish - bamboo stick weapon swhoshes", "qubodup", "https://opengameart.org/content/swish-bamboo-stick-weapon-swhoshes"),
    "starninjas-clash": ("20 Sword Sound Effects (Attacks and Clashes)", "StarNinjas", "https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes"),
}


def db(v):
    return 10 ** (v / 20)


def to_db(v):
    return 20 * math.log10(max(v, 1e-9))


def sec(t):
    return int(round(t * SR))


# ------------------------------------------------------------------ raw files

RAW = Path()
KEY = ""  # the version being made, "name/a": for the credits
used = {}  # pack -> versions
made = set()  # versions with a synthesised part
cache = {}


def ffmpeg(args, data=None):
    r = subprocess.run(["ffmpeg", "-nostdin" if data is None else "-hide_banner", "-v", "error", *args], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        raise SystemExit("ffmpeg failed: " + r.stderr.decode("utf8", "replace").strip())
    return r.stdout


def decode(path):
    out = ffmpeg(["-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"])
    return np.frombuffer(out, dtype="<f4").astype(np.float64)


def find(pack, stem):
    """The file by its name without ending, wherever it lies in the pack. Lossless first if there are several."""
    order = {".flac": 0, ".wav": 1, ".ogg": 2, ".mp3": 3}
    hits = [
        p
        for p in (RAW / pack).rglob("*")
        if p.is_file() and p.suffix.lower() in order and p.stem.lower() == stem.lower() and "__MACOSX" not in p.parts
    ]
    if not hits:
        raise SystemExit(f"missing raw file: {pack}/{stem} (for {KEY})")
    return min(hits, key=lambda p: (order[p.suffix.lower()], len(p.parts), str(p)))


def raw(pack, stem):
    """Without the silence round it, its loudest 50 ms at RMS 1: so the weights in a mix mean something."""
    used.setdefault(pack, set()).add(KEY)
    if (pack, stem) not in cache:
        x = decode(find(pack, stem))
        loud = np.flatnonzero(np.abs(x) > np.max(np.abs(x), initial=0) * db(-40))
        if not len(loud):
            raise SystemExit(f"raw file is silent: {pack}/{stem}")
        cache[pack, stem] = unit(x[max(0, loud[0] - sec(0.001)) : loud[-1] + 1])
    return cache[pack, stem]


def kenney(stem):
    return raw("kenney-rpg", stem)


def step(n):
    return kenney(f"footstep{n:02d}")


def duck(stem):
    return raw("rubberduck-100", stem)


def sand(i):
    return raw("fantozzi-steps", "Fantozzi-Sand" + ("L1", "L2", "L3", "R2", "R3")[i % 5])


def stone(i):
    return raw("fantozzi-steps", "Fantozzi-Stone" + ("L1", "L2", "L3", "R1", "R2")[i % 5])


def swish(n):
    return raw("artisticdude-swishes", f"swish-{n}")


def swosh(n):
    return raw("qubodup-swoshes", f"swosh-{n:02d}")


def clash(n):
    return raw("starninjas-clash", f"sword_clash.{n}")


# ------------------------------------------------------------------ tools


def loudest(x):
    """RMS of the loudest 50 ms."""
    w = sec(0.05)
    if len(x) < w:
        x = np.concatenate([x, np.zeros(w - len(x))])
    c = np.concatenate([[0.0], np.cumsum(x * x)])
    return math.sqrt(max(0.0, float(np.max(c[w:] - c[:-w])) / w))


def unit(x):
    return x / max(loudest(x), 1e-9)


def fades(x, first=0.002, last=0.015):
    x = x.copy()
    a, b = min(sec(first), len(x) // 2), min(sec(last), len(x) // 2)
    x[:a] *= np.linspace(0, 1, a)
    x[len(x) - b :] *= np.linspace(1, 0, b)
    return x


def cut(x, length, at=0.0, last=0.008):
    return fades(x[sec(at) : sec(at) + sec(length)], 0.001, last)


def speed(x, s):
    """Faster and higher (s > 1) or slower and lower."""
    if s > 1:
        x = biquad(x, "low", 0.45 * SR / s)
    return np.interp(np.arange(0, len(x) - 1, s), np.arange(len(x)), x)


def mix(*parts):
    """(sound, weight) or (sound, weight, delay in s); each sound counts as loud as its weight."""
    parts = [(p[0], p[1], sec(p[2]) if len(p) > 2 else 0) for p in parts]
    out = np.zeros(max(len(x) + d for x, _, d in parts))
    for x, w, d in parts:
        out[d : d + len(x)] += unit(x) * w
    return out


def biquad(x, kind, f, gain=0.0):
    """12 dB an octave ('low', 'high'), or a high shelf of `gain` dB. Causal: nothing sounds before the attack."""
    w = 2 * math.pi * f / SR
    c, s = math.cos(w), math.sin(w)
    if kind == "shelf":
        A = 10 ** (gain / 40)
        r = 2 * math.sqrt(A) * s / 2 * math.sqrt(2)
        b0, b1, b2 = A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r)
        a0, a1, a2 = A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r
    else:
        r = s / math.sqrt(2)
        k = 1 - c if kind == "low" else 1 + c
        b0, b1, b2 = k / 2, k if kind == "low" else -k, k / 2
        a0, a1, a2 = 1 + r, -2 * c, 1 - r
    b0, b1, b2, a1, a2 = b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0
    out = []
    z1 = z2 = 0.0
    for v in x.tolist():
        y = b0 * v + z1
        z1 = b1 * v - a1 * y + z2
        z2 = b2 * v - a2 * y
        out.append(y)
    return np.array(out)


def low(x, f):
    return biquad(x, "low", f)


def high(x, f):
    return biquad(x, "high", f)


# ------------------------------------------------------------------ synthesis


def time(length):
    made.add(KEY)
    return np.arange(sec(length)) / SR


def band(rng, length, centres, q):
    """Noise through a band whose centre moves along `centres` (Hz), evenly spaced in time."""
    n = len(time(length))
    f = np.interp(np.linspace(0, len(centres) - 1, n), np.arange(len(centres)), centres)
    g = np.tan(np.pi * f / SR)
    k = 1 / q
    a1 = 1 / (1 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
    out = []
    s1 = s2 = 0.0
    for v, p, r, t in zip(rng.standard_normal(n).tolist(), a1.tolist(), a2.tolist(), a3.tolist()):
        v3 = v - s2
        v1 = p * s1 + r * v3
        v2 = s2 + r * s1 + t * v3
        s1 = 2 * v1 - s1
        s2 = 2 * v2 - s2
        out.append(v1)
    return np.array(out)


def hump(n, top=0.5):
    """Up and down again without a corner; `top`: where the highest point lies (0..1)."""
    x = np.linspace(0, 1, n)
    return np.where(x < top, np.sin(x / top * np.pi / 2), np.cos((x - top) / (1 - top) * np.pi / 2)) ** 2


def sines(length, freqs, decays, weights):
    t = time(length)
    out = np.zeros(len(t))
    for f, d, w in zip(freqs, decays, weights):
        out += w * np.sin(2 * np.pi * f * t) * np.exp(-t / d)
    return fades(out, 0.0005, 0.01)


def knock(*freqs):
    """A short wooden knock."""
    return sines(0.06, freqs, [0.016, 0.009], [1, 0.6])


def thump(f0, f1, length):
    t = time(length)
    f = f0 * (f1 / f0) ** (t / length)
    return fades(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (length * 0.4)), 0.001, 0.02)


# ------------------------------------------------------------------ the sounds: (take 0.., random) -> samples


def step_earth_a(i, rng):
    return low(sand(i), 2200)


def step_earth_b(i, rng):
    return mix((step((0, 1, 2, 6, 7)[i]), 1), (sand(i), 0.25))


def step_wood_a(i, rng):
    p = 1 + 0.04 * (i - 2)
    return mix((step((3, 4, 5, 8, 9)[i]), 1), (knock(190 * p, 410 * p), 0.55))


def step_wood_b(i, rng):
    """A thin dry plank, clearly brighter than A: the wood carries it, the step lies under it."""
    wood = high(speed(cut(duck(("wooden_02", "wooden_03")[i % 2]), 0.13), 0.92 + 0.05 * i), 500)
    return mix((cut(wood, 0.12), 1), (step((3, 4, 5, 8, 9)[i]), 0.3))


def step_stone_a(i, rng):
    return low(stone(i), 4500)


def step_stone_b(i, rng):
    return mix((step(i), 1), (cut(stone(i), 0.04), 0.7))


def step_snow_a(i, rng):
    n = sec(0.17)
    out = np.zeros(n)
    for _ in range(int(rng.integers(14, 25))):
        at = rng.random() ** 1.7 * 0.155  # denser at first
        g = band(rng, rng.uniform(0.004, 0.011), [rng.uniform(900, 3200)] * 2, 1.6)
        g = unit(g * hump(len(g), 0.3)) * rng.uniform(0.35, 1) * (1 - 0.6 * at / 0.155)
        k = sec(at)
        g = g[: n - k]
        out[k : k + len(g)] += g
    t = time(0.17)
    press = np.sin(2 * np.pi * rng.uniform(130, 150) * t) * hump(n, 0.25)
    return mix((out, 1), (press, 0.35))


def step_snow_b(i, rng):
    x = cut(low(speed(sand(i), 0.7), 1800), 0.24)
    t = np.arange(len(x)) / SR
    swell = 0.12 + np.exp(-(((t - 0.035) / 0.028) ** 2)) + rng.uniform(0.6, 0.85) * np.exp(-(((t - rng.uniform(0.12, 0.14)) / 0.035) ** 2))
    return x * swell


def step_water(i, rng):
    x = duck(("splash_01", "splash_02")[i % 2])
    need = 0.22 * 1.15
    at = 0 if i < 2 else min(0.18, max(0, len(x) / SR - need))
    x = speed(cut(x, need, at), 1.15 if i < 2 else 1.2)
    return x * np.exp(-np.arange(len(x)) / SR / 0.09)


def jump_a(i, rng):
    if i < 2:
        x = speed(kenney(("cloth2", "cloth3")[i]), 1.3)
    else:
        x = mix((speed(kenney("cloth3"), 1.42), 1), (speed(kenney("cloth2"), 1.2), 0.6, 0.02))
    return high(x, 200)


def jump_b(i, rng):
    breath = band(rng, 0.14, [450 + 60 * i, 900, 1700 + 150 * i], 0.9)
    return mix((cut(speed(step(7), (1, 0.93, 1.08)[i]), 0.1), 0.8), (breath * hump(len(breath), 0.6), 0.6))


def land_soft(i, rng):
    return mix((speed(kenney("dropLeather"), (1, 0.93, 1.07)[i]), 1), (step((0, 6, 2)[i]), 0.6))


def land_hard_a(i, rng):
    return mix((low(speed(duck("slam_04"), (1, 0.93, 1.08)[i]), 900), 1), (speed(kenney("dropLeather"), (1, 1.06, 0.94)[i]), 0.5, 0.004 * i))


def land_hard_b(i, rng):
    p = (1, 0.94, 1.06)[i]
    return mix((thump(95 * p, 55 * p, 0.14), 1), (sand(i + 1), 0.45))


def roll(i, rng):
    a, b = kenney("cloth1"), kenney("clothBelt")
    x = (
        mix((a, 1), (b, 0.6, 0.1)),
        mix((speed(b, 0.93), 0.8), (speed(a, 1.06), 1, 0.07)),
        mix((speed(a, 0.93), 1), (speed(b, 1.08), 0.5, 0.17)),
    )[i]
    return low(x, 2500)


def sword_swish_a(i, rng):
    p = 1 + 0.05 * (i - 2)
    air = band(rng, 0.15, [1200 * p, 3800 * p, 1800 * p], 2.2)
    return mix((swish((1, 4, 7, 9, 13)[i]), 0.8), (air * hump(len(air), 0.45), 1))


def sword_swish_b(i, rng):
    x = high(swosh((8, 11, 12, 17, 22)[i]), 350)
    freqs = np.array([5200, 6150, 7400, 8700]) * rng.uniform(0.97, 1.03, 4)
    shimmer = sines(0.22, freqs, [0.09, 0.07, 0.05, 0.04], [1, 0.8, 0.6, 0.4])
    return mix((x, 1), (shimmer * hump(len(shimmer), 0.3), 0.1, 0.02))


def hit_body_a(i, rng):
    s = (1, 0.92, 1.08, 0.97)[i]
    return low(mix((speed(kenney("chop"), s), 1), (speed(kenney("dropLeather"), 2 - s), (0.7, 0.9, 0.6, 1.1)[i], (0, 0.004, 0.002, 0.008)[i])), 2500)


def hit_body_b(i, rng):
    s = (1, 1, 0.92, 0.93)[i]
    f = 110 * (1, 1.05, 0.94, 0.98)[i]
    return mix((speed(duck(("hit_03", "hit_04")[i % 2]), s), 1), (thump(f * 1.1, f * 0.9, 0.12), 0.7))


def blade_a(i, rng):
    return biquad(clash((2, 4, 5, 7, 8)[i]), "shelf", 7000, -6)


def blade_b(i, rng):
    freqs = np.array([1900, 2730, 3620, 4870, 6240, 7800]) * rng.uniform(0.96, 1.04, 6)
    steel = sines(0.25, freqs, [0.08, 0.07, 0.055, 0.045, 0.03, 0.022], [1, 0.9, 0.8, 0.6, 0.45, 0.3])
    return mix((steel, 1), (speed(kenney("metalLatch"), (1, 0.94, 1.06, 0.9, 1.1)[i]), 0.6))


def throw_a(i, rng):
    x = swish((10, 11, 12, 11)[i])
    if i == 3:
        x = mix((x, 1), (swish(10), 0.7, 0.015))
    return high(speed(x, (1.2, 1.2, 1.2, 1.32)[i]), 500)


def throw_b(i, rng):
    p = (1, 1.06, 0.95, 1.02)[i]
    x = band(rng, 0.16, [2500 * p, 5000 * p, 3300 * p], 2.5)
    t = np.arange(len(x)) / SR
    return x * (0.55 - 0.45 * np.cos(2 * np.pi * 38 * t + 0.6 * i)) * hump(len(x), 0.3)


def shuriken_wood(i, rng):
    s = (1.25, 1.17, 1.33, 1.21)[i]
    f = 420 * (1, 0.95, 1.05, 1.02)[i]
    return mix((speed(kenney("chop"), s), 1), (knock(f, f * 2.3), (0.6, 0.75, 0.5, 0.9)[i]), (cut(clash((2, 4, 5, 7)[i]), 0.03), 0.1))


def shuriken_stone(i, rng):
    s = (1, 0.94, 1.06, 1.02)[i]
    return mix(
        (cut(speed(kenney("metalClick"), s), 0.12), (1, 0.7, 0.9, 0.5)[i]),
        (cut(speed(duck("metal_11"), 2 - s), 0.12), (0.6, 0.9, 0.7, 1)[i]),
        (cut(stone(i), 0.03), 0.6),
    )


# name/version: recipe, takes, level (dBFS), length (s), fade out (s)
TABLE = {
    "step-earth/a": (step_earth_a, 5, -31, 0.16, 0.05),
    "step-earth/b": (step_earth_b, 5, -31, 0.18, 0.05),
    "step-wood/a": (step_wood_a, 5, -29, 0.18, 0.05),
    "step-wood/b": (step_wood_b, 5, -29, 0.18, 0.05),
    "step-stone/a": (step_stone_a, 5, -30, 0.14, 0.04),
    "step-stone/b": (step_stone_b, 5, -30, 0.16, 0.05),
    "step-snow/a": (step_snow_a, 5, -31, 0.17, 0.03),
    "step-snow/b": (step_snow_b, 5, -31, 0.22, 0.05),
    "step-water/a": (step_water, 4, -28, 0.22, 0.06),
    "jump/a": (jump_a, 3, -31, 0.16, 0.05),
    "jump/b": (jump_b, 3, -31, 0.14, 0.03),
    "land-soft/a": (land_soft, 3, -27, 0.2, 0.06),
    "land-hard/a": (land_hard_a, 3, -20, 0.32, 0.12),
    "land-hard/b": (land_hard_b, 3, -20, 0.24, 0.08),
    "roll/a": (roll, 3, -28, 0.35, 0.08),
    "sword-swish/a": (sword_swish_a, 5, -25, 0.16, 0.03),
    "sword-swish/b": (sword_swish_b, 5, -25, 0.25, 0.05),
    "hit-body/a": (hit_body_a, 4, -19, 0.18, 0.05),
    "hit-body/b": (hit_body_b, 4, -19, 0.16, 0.04),
    "blade-on-blade/a": (blade_a, 5, -19, 0.3, 0.1),
    "blade-on-blade/b": (blade_b, 5, -19, 0.25, 0.05),
    "shuriken-throw/a": (throw_a, 4, -26, 0.16, 0.03),
    "shuriken-throw/b": (throw_b, 4, -26, 0.16, 0.03),
    "shuriken-wood/a": (shuriken_wood, 4, -22, 0.16, 0.05),
    "shuriken-stone/a": (shuriken_stone, 4, -23, 0.12, 0.03),
}


# ------------------------------------------------------------------ the finished take


def finish(x, level, length, fade):
    x = high(x, 30)
    x = x * db(level) / max(loudest(x), 1e-9)
    # a little above the threshold it is measured by, since the fade in takes some away
    first = np.flatnonzero(np.abs(x) > SILENCE * 1.6)
    if not len(first):
        raise SystemExit(f"{KEY}: nothing left of it")
    x = x[max(0, first[0] - sec(0.001)) :][: sec(length)]
    x = x[: np.flatnonzero(np.abs(x) > SILENCE / 4)[-1] + 1]
    x = fades(x - np.mean(x), 0.002, max(0.015, min(fade, len(x) / SR / 2)))
    x -= np.mean(x) * hump(len(x)) * 2  # what the fades brought back of it, without a step at the ends
    return x * db(level) / loudest(x)


def encode(x, folder):
    path = folder / "take.mp3"
    # into a file, not a pipe: only then can ffmpeg write the header that tells decoders of the encoder's delay
    ffmpeg(
        ["-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-id3v2_version", "0", "-c:a", "libmp3lame", "-b:a", BITRATE, str(path)],
        x.astype("<f4").tobytes(),
    )
    return path.read_bytes(), decode(path)


def measure(x):
    loud = np.flatnonzero(np.abs(x) > SILENCE)
    if not len(loud):
        return {"length": len(x) / SR, "peak": -180.0, "level": -180.0, "start": len(x) / SR, "end": 0.0}
    return {
        "length": len(x) / SR,
        "peak": to_db(float(np.max(np.abs(x)))),
        "level": to_db(loudest(x)),
        "start": loud[0] / SR,
        "end": (len(x) - 1 - loud[-1]) / SR,
    }


def settle(x, level, folder):
    """Encode, listen to the result, correct the gain by it. The peak bound comes before the level."""
    down = 0.0
    for _ in range(6):
        data, back = encode(x, folder)
        m = measure(back)
        want = level - m["level"]
        room = PEAK - 0.1 - m["peak"]
        by = min(want, room)
        down = max(0.0, want - room) if room < want else 0.0
        if m["peak"] <= PEAK and abs(by) < 0.15:
            break
        x = x * db(by)
    return data, m, down


def credits():
    lines = ["Sound effects of River Ninja (first.bin), made by src/audio/tools/make.py.", "All recordings are CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); they are cut, filtered and mixed.", ""]
    for pack, (title, author, url) in PACKS.items():
        if pack not in used:
            continue
        lines += [f'"{title}"', f"  Author:  {author}", f"  Address: {url}", "  Licence: CC0 1.0", "  Used in: " + ", ".join(k for k in TABLE if k in used[pack]), ""]
    raws = set().union(*used.values())
    lines += ["Synthesised by the script"]
    lines += ["  Wholly:  " + (", ".join(k for k in TABLE if k in made and k not in raws) or "none")]
    lines += ["  In part: " + (", ".join(k for k in TABLE if k in made and k in raws) or "none")]
    return "\n".join(lines) + "\n"


def main():
    global RAW, KEY
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    RAW, out = Path(sys.argv[1]), Path(sys.argv[2])
    blob = b""
    index = {}
    wrong = []
    seen = {}
    print(f"{'name':<20}{'take':>5}{'length':>9}{'peak':>8}{'level':>8}{'start':>8}{'end':>8}{'bytes':>8}")
    with tempfile.TemporaryDirectory() as tmp:
        for KEY, (recipe, takes, level, length, fade) in TABLE.items():
            index[KEY] = []
            for i in range(takes):
                rng = np.random.Generator(np.random.PCG64(zlib.crc32(f"{KEY}/{i}".encode())))
                data, m, down = settle(finish(recipe(i, rng), level, length, fade), level, Path(tmp))
                note = f"  turned down {down:.1f} dB for its peak" if down > 0.15 else ""
                print(f"{KEY:<20}{i + 1:>5}{m['length'] * 1000:>6.0f} ms{m['peak']:>8.1f}{m['level']:>8.1f}{m['start'] * 1000:>5.1f} ms{m['end'] * 1000:>5.0f} ms{len(data):>8}{note}")
                take = f"{KEY} take {i + 1}"
                if m["peak"] > PEAK:
                    wrong.append(f"{take}: peak {m['peak']:.1f} dBFS")
                if abs(m["level"] - level) > OFF and not note:
                    wrong.append(f"{take}: level {m['level']:.1f} instead of {level} dBFS")
                if m["start"] > QUIET_START:
                    wrong.append(f"{take}: {m['start'] * 1000:.1f} ms of silence at the start")
                if m["length"] > LONGEST:
                    wrong.append(f"{take}: {m['length']:.2f} s long")
                if data in seen:
                    wrong.append(f"{take}: the same as {seen[data]}")
                seen[data] = take
                index[KEY].append([len(blob), len(data)])
                blob += data
    print(f"{len(seen)} takes, {len(blob) / 1000:.0f} kB")
    if len(blob) > ALL:
        wrong.append(f"{len(blob)} bytes in all, {ALL} allowed")
    if wrong:
        print("\nNothing written:\n  " + "\n  ".join(wrong), file=sys.stderr)
        raise SystemExit(1)
    out.mkdir(parents=True, exist_ok=True)
    (out / "first.bin").write_bytes(blob)
    (out / "first.json").write_text(json.dumps(index, separators=(",", ":")) + "\n", encoding="utf8")
    (out / "CREDITS.txt").write_text(credits(), encoding="utf8")


if __name__ == "__main__":
    main()
