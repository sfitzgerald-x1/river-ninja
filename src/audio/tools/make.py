#!/usr/bin/env python3
"""Makes public/sfx/first.bin, first.json, loudness.json and CREDITS.txt from the raw packs.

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
OFF = 1.0  # dB, how far the loudness may be off
QUIET_START = 0.005  # s
LONGEST = 0.6  # s
ALL = 600_000  # bytes
SILENCE = 10 ** (-50 / 20)  # the game looks for the start with the same threshold …
SOFT = 10 ** (-36 / 20)  # … or with this much of the peak, if that is less

# folder: title, author, address, what else there is to say of the licence
STARNINJAS = ("20 Sword Sound Effects (Attacks and Clashes)", "StarNinjas", "https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes", "")
PACKS = {
    "kenney-rpg": ("50 RPG sound effects", "Kenney", "https://opengameart.org/content/50-rpg-sound-effects", ""),
    "rubberduck-100": ("100 CC0 SFX", "rubberduck", "https://opengameart.org/content/100-cc0-sfx", ""),
    "haeldb-steps": ("Footsteps Leather, Cloth, Armor", "HaelDB", "https://opengameart.org/content/footsteps-leather-cloth-armor", " (offered under OGA-BY 3.0 or CC0 1.0; used here under CC0 1.0)"),
    "fantozzi-steps": ("Fantozzi's Footsteps (Grass/Sand & Stone)", "Fantozzi (submitted by qubodup)", "https://opengameart.org/content/fantozzis-footsteps-grasssand-stone", ""),
    "qubodup-impact": ("Impact", "qubodup", "https://opengameart.org/content/impact", ""),
    "qubodup-punch": ("Punch", "qubodup", "https://opengameart.org/content/punch", ""),
    "qubodup-towel": ("12 wet towel hitting/falling/punching floor sounds", "qubodup", "https://opengameart.org/content/12-wet-towel-hittingfallingpunching-floor-sounds", ""),
    "eldritch-meat": ("Ripping Into Meat", "Eldritch Grim", "https://opengameart.org/content/ripping-into-meat", ""),
    "starninjas-clash": STARNINJAS,
    "starninjas-sword": STARNINJAS,  # the same pack: its swings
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


def cloth(i):
    return kenney(f"cloth{i % 4 + 1}")


def duck(stem):
    return raw("rubberduck-100", stem)


def cloth_step(i):
    return raw("haeldb-steps", f"step_cloth{i % 4 + 1}")


def stone(i):
    return raw("fantozzi-steps", "Fantozzi-Stone" + ("L1", "L2", "L3", "R1", "R2")[i % 5])


def meat_blow(i):
    return raw("qubodup-impact", "qubodupImpactMeat" + ("02", "01")[i % 2])


def punch(i):
    return raw("qubodup-punch", f"qubodupPunch{i % 4 + 2:02d}")


def towel(n):
    return raw("qubodup-towel", f"wet_towel_on_floor-{n:02d}")


MEAT = [(3.61, 3.79), (7.70, 7.86), (14.80, 14.93), (26.92, 27.10), (2.98, 3.17), (1.82, 2.03)]  # s, in the whole recording


def meat(i):
    pack, stem = "eldritch-meat", "rippingintomeat_0"
    used.setdefault(pack, set()).add(KEY)
    if (pack, stem) not in cache:
        cache[pack, stem] = decode(find(pack, stem))  # (whole: the times count from its start)
    a, b = MEAT[i]
    x = cache[pack, stem][sec(a) : sec(b)]
    if not len(x):
        raise SystemExit(f"{pack}/{stem} is shorter than {b} s")
    return unit(x)


def edge(i):
    return raw("starninjas-sword", ("sword.1", "sword.10")[i % 2])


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


def a_curve(f):
    """The A-weighting as a factor, before it is set to 1 at 1 kHz."""
    f2 = np.asarray(f, dtype=np.float64) ** 2
    return 12194.0**2 * f2 * f2 / ((f2 + 20.6**2) * np.sqrt((f2 + 107.7**2) * (f2 + 737.9**2)) * (f2 + 12194.0**2))


def ear(x):
    """As `loudest`, after A-weighting: how loud it is to the ear."""
    n = len(x) + sec(0.3)  # room, so that the end does not run into the start
    curve = a_curve(np.fft.rfftfreq(n, 1 / SR)) / a_curve(1000.0)
    return loudest(np.fft.irfft(np.fft.rfft(x, n) * curve, n))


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


def dull(x, f):
    """24 dB an octave."""
    return low(low(x, f), f)


def middle(x, lo, hi):
    return high(low(x, hi), lo)


def attack(x, rise):
    """From its first strong moment on, swelling in for `rise` s: no lead-in, no click."""
    x = x[max(0, int(np.argmax(np.abs(x) >= 0.5 * np.max(np.abs(x)))) - sec(0.001)) :].copy()
    n = min(sec(rise), len(x))
    x[:n] *= np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def piece(x, length, at=0.0):
    """As `cut`, but never from behind its end."""
    return cut(x, length, max(0.0, min(at, len(x) / SR - length)))


def rounded(x, over=9.0):
    """Rounds off what stands more than `over` dB above its loudest 50 ms, so that a dull sound can be loud."""
    top = loudest(x) * db(over)
    return top * np.tanh(x / top)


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


# ------------------------------------------------------------------ the sounds: (take 0.., random) -> samples
# What he does is quiet: nothing in it knocks, clicks or rings. Phones play nothing under 300 Hz, so every step keeps some of 400 to 1500 Hz.


def sole(i, rng, top=2800):
    """A bare cloth sole."""
    x = dull(speed(cloth_step(i), (1, 0.94, 1.05, 0.98, 1.1)[i % 5]), top)
    rise = rng.uniform(0.006, 0.01)
    return mix((attack(x, rise), 1), (attack(middle(x, 400, 1500), rise), 0.35))


def brush(i, rng, top=1700):
    """Hardly more than the brush of cloth."""
    x = attack(dull(speed(cloth(i), (1, 1.08, 0.94, 1.04, 0.88)[i % 5]), top), 0.012)
    return mix((cut(x, 0.13, 0, 0.07), 1), (sole(i + 2, rng, top), 0.2))


def on_earth(x):
    return low(x, 1200)


def on_wood(x, i, rng):
    """A trace of the hollow under the board: noise, so that it does not knock."""
    body = band(rng, 0.09, [188 + 5 * (i - 2), 172 + 5 * (i - 2)], 3)
    return mix((x, 1), (body * hump(len(body), 0.3), 0.25))


def on_stone(x, i, grit):
    return mix((cut(x, 0.11, 0, 0.05), 1), (attack(cut(dull(stone(i), 2800), 0.06, 0, 0.03), 0.006), grit))


def on_snow(x, rng, crunch):
    """A few soft grains over the cloth."""
    n = sec(0.17)
    out = np.zeros(n)
    for _ in range(int(rng.integers(7, 12))):
        at = rng.random() ** 1.5 * 0.13  # denser at first
        g = band(rng, rng.uniform(0.008, 0.016), [rng.uniform(800, 2300)] * 2, 1.4)
        g = unit(g * hump(len(g), 0.4)) * rng.uniform(0.35, 1) * (1 - 0.6 * at / 0.13)
        k = sec(at)
        g = g[: n - k]
        out[k : k + len(g)] += g
    return mix((x, 1), (dull(out, 2600), crunch, 0.006))


def step_earth_a(i, rng):
    return on_earth(sole(i, rng))


def step_earth_b(i, rng):
    return on_earth(brush(i, rng))


def step_wood_a(i, rng):
    return on_wood(sole(i, rng), i, rng)


def step_wood_b(i, rng):
    return on_wood(brush(i, rng), i, rng)


def step_stone_a(i, rng):
    return on_stone(sole(i, rng), i, 0.14)


def step_stone_b(i, rng):
    return on_stone(brush(i, rng, 2200), i, 0.1)


def step_snow_a(i, rng):
    return on_snow(sole(i, rng), rng, 0.25)


def step_snow_b(i, rng):
    return on_snow(brush(i, rng), rng, 0.22)


def step_water(i, rng):
    """A leg through shallow water: a soft push, then a trickle."""
    one, other = duck(("splash_01", "splash_02")[i % 2]), duck(("splash_02", "splash_01")[i % 2])
    push = attack(dull(speed(piece(one, 0.27, (0, 0, 0.07, 0.07)[i]), (0.8, 0.75, 0.7, 0.78)[i]), 750), 0.03)
    push = push * np.exp(-np.arange(len(push)) / SR / 0.12)
    trickle = attack(middle(speed(piece(other, 0.24, 0.15), (0.85, 0.9, 0.8, 0.88)[i]), 700, 1900), 0.05)
    return mix((push, 1), (trickle, 0.3, 0.06))


def jump(i, rng):
    x = attack(dull(speed(cloth(i + 1), (1.15, 1.08, 1.2)[i]), 2400), 0.012)
    return mix((x, 1), (attack(dull(speed(cloth(i + 2), 1), 1600), 0.02), 0.4, 0.02))


def weight(rng, f, length, rise=0.01):
    """A dull weight that comes down: no edge at its start, no note in it."""
    t = time(length)
    tone = np.sin(2 * np.pi * np.cumsum(f * (1.08 - 0.16 * t / length)) / SR)
    x = unit(tone) + 0.6 * unit(band(rng, length, [f * 1.2, f], 2))
    n = min(sec(rise), len(x))
    env = np.exp(-t / (length * 0.35))
    env[:n] *= np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    return fades(x * env, 0.001, length * 0.3)


def land_soft(i, rng):
    return mix((sole(i, rng, 2200), 1), (attack(dull(cloth(i), 1800), 0.012), 0.6, 0.004), (weight(rng, (92, 86, 98)[i], 0.16), 0.9))


def land_hard(i, rng):
    x = mix((weight(rng, (84, 78, 90)[i], 0.28, 0.012), 1), (attack(dull(speed(cloth(i + 1), 0.9), 1800), 0.012), 0.4), (sole(i, rng, 1500), 0.4, 0.005))
    return rounded(x)


def roll(i, rng):
    s = (1, 0.93, 1.06)[i]
    parts = [(attack(dull(speed(cloth(i + k), s * (0.95 + 0.05 * k)), 2000), 0.03), (0.7, 1, 0.6)[k], (0, 0.11, 0.23)[k] / s) for k in range(3)]
    return mix(*parts)


def swing(i, rng, heavy, sleeve=0.0, steel=0.0):
    """Broad air that swells and falls with the arc, and what goes with it."""
    p = 1 + 0.06 * (i % 5 - 2)
    length = (0.31 if heavy else 0.19) * rng.uniform(0.96, 1.04)
    if heavy:
        air = band(rng, length, [f * p for f in (300, 620, 900, 520, 420, 700, 320)], 0.6)
        n = len(air)
        a, b = int(n * 0.68), int(n * 0.5)
        env = np.zeros(n)
        env[:a] += hump(a, 0.5)
        env[b:] += 0.55 * hump(n - b, 0.45)  # it swells once more at the end
        air = low(air, 3000)
    else:
        air = band(rng, length, [f * p for f in (500, 1050, 1600, 1050, 500)], 0.7)
        env = hump(len(air), rng.uniform(0.44, 0.54))
        air = low(air, 4500)
    parts = [(air * env, 1)]
    if sleeve:
        parts.append((along(middle(speed(cloth(i), 0.75 if heavy else 0.95), 400, 1800 if heavy else 2800), env), sleeve))
    if steel:
        parts.append((along(edge(i), env), steel))
    return mix(*parts)


def along(x, env):
    """x, from its first strong moment on, under the swell `env`."""
    x = attack(x, 0.002)[: len(env)]
    return x * env[: len(x)]


def swish_a(i, rng):
    return swing(i, rng, False)


def swish_b(i, rng):
    return swing(i, rng, False, sleeve=0.6)


def swish_c(i, rng):
    return swing(i, rng, False, steel=db(-17))


def swish_heavy_a(i, rng):
    return swing(i + 1, rng, True)


def swish_heavy_b(i, rng):
    return swing(i + 1, rng, True, sleeve=0.6)


def swish_heavy_c(i, rng):
    return swing(i + 1, rng, True, steel=db(-19))


def body(i, heavy):
    """The blow under the cut: a punch at 50 Hz, raised to where it is felt (about 110 Hz, heavy 95)."""
    return attack(dull(speed(punch(i), (1.9 if heavy else 2.2) * (1, 1.06, 0.94, 1.03)[i % 4]), 320), 0.006)


def tear(i, rng, length):
    """Cloth that is cut: short, from high to low."""
    x = attack(high(speed(cloth(i), 1.35), 1200), 0.002)[: sec(length)]
    x = low(x, 5000) * hump(len(x), 0.25)
    n = band(rng, length, [4000, 2600, 1500], 1)
    return mix((x, 1), (low(n, 5500) * hump(len(n), 0.2), 0.7))


def blow_meat(i, rng, heavy):
    s = (1, 0.94, 1.07, 0.9)[i] * (0.82 if heavy else 1)
    parts = [(attack(low(speed(meat_blow(i), s), 4500), 0.004), 1), (body(i, heavy), 1.1 if heavy else 0.8, 0.004)]
    if heavy:
        parts.append((attack(dull(speed(meat_blow(i + 1), 0.65), 1500), 0.03), 0.4, 0.09))
    return rounded(mix(*parts))


def blow_towel(i, rng, heavy):
    n = ((10, 7, 3) if heavy else (3, 5, 7, 8))[i]
    x = attack(low(speed(cut(towel(n), 0.45), (0.85 if heavy else 1) * (1, 1.04, 0.95, 1)[i]), 2200), 0.01)
    parts = [(tear(i, rng, 0.05), 0.45), (x, 1, 0.012), (body(i, heavy), 1 if heavy else 0.7, 0.014)]
    if heavy:
        parts.append((attack(dull(speed(towel(8), 0.7), 900), 0.04), 0.4, 0.1))
    return rounded(mix(*parts))


def blow_cut(i, rng, heavy):
    parts = [
        (tear(i, rng, 0.07 if heavy else 0.06), 0.8),
        (attack(low(speed(meat(((4, 5, 0) if heavy else (0, 1, 2, 3))[i]), 0.85 if heavy else 1), 5000), 0.005), 1, 0.045),
        (body(i, heavy), 1 if heavy else 0.7, 0.045),
    ]
    if heavy:
        parts.append((attack(dull(speed(meat((1, 3, 2)[i]), 0.7), 1500), 0.03), 0.4, 0.14))
    return rounded(mix(*parts))


def hit_a(i, rng):
    return blow_meat(i, rng, False)


def hit_b(i, rng):
    return blow_towel(i, rng, False)


def hit_c(i, rng):
    return blow_cut(i, rng, False)


def hit_heavy_a(i, rng):
    return blow_meat(i, rng, True)


def hit_heavy_b(i, rng):
    return blow_towel(i, rng, True)


def hit_heavy_c(i, rng):
    return blow_cut(i, rng, True)


def blade_a(i, rng):
    return biquad(clash((2, 4, 5, 7, 8)[i]), "shelf", 7000, -6)


def blade_b(i, rng):
    freqs = np.array([1900, 2730, 3620, 4870, 6240, 7800]) * rng.uniform(0.96, 1.04, 6)
    steel = sines(0.25, freqs, [0.08, 0.07, 0.055, 0.045, 0.03, 0.022], [1, 0.9, 0.8, 0.6, 0.45, 0.3])
    return mix((steel, 1), (speed(kenney("metalLatch"), (1, 0.94, 1.06, 0.9, 1.1)[i]), 0.6))


def breath(rng, length, p):
    x = low(band(rng, length, [650 * p, 1400 * p, 700 * p], 0.8), 3500)
    return x * hump(len(x), 0.4)


def throw_a(i, rng):
    sleeve = attack(dull(speed(cloth(i), 1.2), 2400), 0.008)
    return mix((breath(rng, 0.09, (1, 1.08, 0.93, 1.04)[i]), 1), (cut(sleeve, 0.05, 0, 0.03), 0.4, (0.02, 0.026, 0.016, 0.03)[i]))


def throw_b(i, rng):
    paper = attack(dull(speed(duck(f"paper_{i + 1:02d}"), 0.9), 1900), 0.006)
    return mix((breath(rng, 0.09, (1, 0.94, 1.07, 0.97)[i]), 1), (cut(paper, 0.06, 0, 0.035), 0.5, (0.018, 0.024, 0.014, 0.028)[i]))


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


# The steel comes first: it is made to a plain level (dBFS), and the others are measured against it.
STEEL = ("blade-on-blade/a", "blade-on-blade/b")

# name/version: recipe, takes, how loud (dB to the ear against blade-on-blade/a; the steel: dBFS), length (s), fade out (s)
TABLE = {
    "blade-on-blade/a": (blade_a, 5, -19, 0.3, 0.1),
    "blade-on-blade/b": (blade_b, 5, -19, 0.25, 0.05),
    "step-earth/a": (step_earth_a, 5, -26, 0.18, 0.07),
    "step-earth/b": (step_earth_b, 5, -26, 0.18, 0.07),
    "step-wood/a": (step_wood_a, 5, -26, 0.18, 0.07),
    "step-wood/b": (step_wood_b, 5, -26, 0.18, 0.07),
    "step-stone/a": (step_stone_a, 5, -26, 0.13, 0.05),
    "step-stone/b": (step_stone_b, 5, -26, 0.13, 0.05),
    "step-snow/a": (step_snow_a, 5, -24, 0.19, 0.06),
    "step-snow/b": (step_snow_b, 5, -24, 0.19, 0.06),
    "step-water/a": (step_water, 4, -14, 0.35, 0.12),
    "jump/a": (jump, 3, -26, 0.17, 0.07),
    "land-soft/a": (land_soft, 3, -22, 0.2, 0.08),
    "land-hard/a": (land_hard, 3, -14, 0.3, 0.12),
    "roll/a": (roll, 3, -24, 0.45, 0.12),
    "sword-swish/a": (swish_a, 5, -15, 0.2, 0.03),
    "sword-swish/b": (swish_b, 5, -15, 0.2, 0.03),
    "sword-swish/c": (swish_c, 5, -15, 0.2, 0.03),
    "sword-swish-heavy/a": (swish_heavy_a, 3, -11, 0.33, 0.05),
    "sword-swish-heavy/b": (swish_heavy_b, 3, -11, 0.33, 0.05),
    "sword-swish-heavy/c": (swish_heavy_c, 3, -11, 0.33, 0.05),
    "hit-body/a": (hit_a, 4, -5, 0.2, 0.08),
    "hit-body/b": (hit_b, 4, -5, 0.2, 0.08),
    "hit-body/c": (hit_c, 4, -5, 0.22, 0.08),
    "hit-body-heavy/a": (hit_heavy_a, 3, -2, 0.3, 0.14),
    "hit-body-heavy/b": (hit_heavy_b, 3, -2, 0.32, 0.14),
    "hit-body-heavy/c": (hit_heavy_c, 3, -2, 0.32, 0.14),
    "shuriken-throw/a": (throw_a, 4, -22, 0.1, 0.03),
    "shuriken-throw/b": (throw_b, 4, -22, 0.1, 0.03),
    "shuriken-wood/a": (shuriken_wood, 4, -11, 0.16, 0.05),
    "shuriken-stone/a": (shuriken_stone, 4, -10, 0.12, 0.03),
}


# ------------------------------------------------------------------ the finished take


def silence(x):
    """Under this it is silence, as the game has it (engine.ts, onset)."""
    return min(SILENCE, float(np.max(np.abs(x), initial=0)) * SOFT)


def finish(x, level, length, fade, loud):
    """`loud`: the measure the level is meant by, `loudest` or `ear`."""
    x = high(x, 30)
    x = x * db(level) / max(loud(x), 1e-9)
    quiet = SILENCE if loud is loudest else silence(x)
    # a little above the threshold it is measured by, since the fade in takes some away
    first = np.flatnonzero(np.abs(x) > quiet * 1.6)
    if not len(first):
        raise SystemExit(f"{KEY}: nothing left of it")
    x = x[max(0, first[0] - sec(0.001)) :][: sec(length)]
    x = x[: np.flatnonzero(np.abs(x) > quiet / 4)[-1] + 1]
    x = fades(x - np.mean(x), 0.002, max(0.015, min(fade, len(x) / SR / 2)))
    x -= np.mean(x) * hump(len(x)) * 2  # what the fades brought back of it, without a step at the ends
    return x * db(level) / loud(x)


def encode(x, folder):
    path = folder / "take.mp3"
    # into a file, not a pipe: only then can ffmpeg write the header that tells decoders of the encoder's delay
    ffmpeg(
        ["-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-id3v2_version", "0", "-c:a", "libmp3lame", "-b:a", BITRATE, str(path)],
        x.astype("<f4").tobytes(),
    )
    return path.read_bytes(), decode(path)


def measure(x):
    loud = np.flatnonzero(np.abs(x) > silence(x))
    if not len(loud):
        return {"length": len(x) / SR, "peak": -180.0, "level": -180.0, "ear": -180.0, "start": len(x) / SR, "end": 0.0}
    return {
        "length": len(x) / SR,
        "peak": to_db(float(np.max(np.abs(x)))),
        "level": to_db(loudest(x)),
        "ear": to_db(ear(x)),
        "start": loud[0] / SR,
        "end": (len(x) - 1 - loud[-1]) / SR,
    }


def settle(x, level, by, folder):
    """Encode, listen to the result, correct the gain by it. `by`: which measure, "level" or "ear". The peak bound comes first."""
    down = 0.0
    for _ in range(6):
        data, back = encode(x, folder)
        m = measure(back)
        want = level - m[by]
        room = PEAK - 0.1 - m["peak"]
        more = min(want, room)
        down = max(0.0, want - room) if room < want else 0.0
        if m["peak"] <= PEAK and abs(more) < 0.15:
            break
        x = x * db(more)
    return data, m, down


def credits():
    lines = ["Sound effects of River Ninja (first.bin), made by src/audio/tools/make.py.", "All recordings are CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); they are cut, filtered and mixed.", ""]
    for pack in dict.fromkeys(PACKS.values()):  # (two folders can hold one pack)
        keys = set().union(*(used.get(folder, set()) for folder in PACKS if PACKS[folder] == pack))
        if not keys:
            continue
        title, author, url, note = pack
        lines += [f'"{title}"', f"  Author:  {author}", f"  Address: {url}", f"  Licence: CC0 1.0{note}", "  Used in: " + ", ".join(k for k in TABLE if k in keys), ""]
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
    loudness = {}
    steel = 0.0  # blade-on-blade/a to the ear, dBFS
    wrong = []
    seen = {}
    print("ear: dB to the ear, against blade-on-blade/a")
    print(f"{'name':<22}{'take':>5}{'length':>9}{'peak':>8}{'level':>8}{'ear':>8}{'start':>8}{'end':>8}{'bytes':>8}")
    with tempfile.TemporaryDirectory() as tmp:
        for KEY, (recipe, takes, aim, length, fade) in TABLE.items():
            plain = KEY in STEEL
            loud, by, level = (loudest, "level", aim) if plain else (ear, "ear", steel + aim)
            index[KEY] = []
            rows = []
            for i in range(takes):
                rng = np.random.Generator(np.random.PCG64(zlib.crc32(f"{KEY}/{i}".encode())))
                data, m, down = settle(finish(recipe(i, rng), level, length, fade, loud), level, by, Path(tmp))
                note = f"  turned down {down:.1f} dB for its peak" if down > 0.15 else ""
                rows.append((i, m, len(data), note))
                take = f"{KEY} take {i + 1}"
                if m["peak"] > PEAK:
                    wrong.append(f"{take}: peak {m['peak']:.1f} dBFS")
                if abs(m[by] - level) > OFF and not note:
                    wrong.append(f"{take}: {by} {m[by]:.1f} instead of {level:.1f} dBFS")
                if m["start"] > QUIET_START:
                    wrong.append(f"{take}: {m['start'] * 1000:.1f} ms of silence at the start")
                if m["length"] > LONGEST:
                    wrong.append(f"{take}: {m['length']:.2f} s long")
                if data in seen:
                    wrong.append(f"{take}: the same as {seen[data]}")
                seen[data] = take
                index[KEY].append([len(blob), len(data)])
                blob += data
            mean = sum(m["ear"] for _, m, _, _ in rows) / takes
            if KEY == STEEL[0]:
                steel = mean
            loudness[KEY] = {"db": round(mean - steel, 1) + 0.0}
            for i, m, size, note in rows:
                print(f"{KEY:<22}{i + 1:>5}{m['length'] * 1000:>6.0f} ms{m['peak']:>8.1f}{m['level']:>8.1f}{m['ear'] - steel:>8.1f}{m['start'] * 1000:>5.1f} ms{m['end'] * 1000:>5.0f} ms{size:>8}{note}")
    print("\nto the ear, mean of the takes")
    for key, row in loudness.items():
        print(f"{key:<22}{row['db']:>8.1f}")
    print(f"{len(seen)} takes, {len(blob) / 1000:.0f} kB")
    if len(blob) > ALL:
        wrong.append(f"{len(blob)} bytes in all, {ALL} allowed")
    if wrong:
        print("\nNothing written:\n  " + "\n  ".join(wrong), file=sys.stderr)
        raise SystemExit(1)
    out.mkdir(parents=True, exist_ok=True)
    (out / "first.bin").write_bytes(blob)
    (out / "first.json").write_text(json.dumps(index, separators=(",", ":")) + "\n", encoding="utf8")
    (out / "loudness.json").write_text(json.dumps(loudness, indent=1) + "\n", encoding="utf8")
    (out / "CREDITS.txt").write_text(credits(), encoding="utf8")


if __name__ == "__main__":
    main()
