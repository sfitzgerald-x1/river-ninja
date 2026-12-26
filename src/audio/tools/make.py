#!/usr/bin/env python3
"""Makes public/sfx/first.bin, loops.bin and a file for each season, each with its table (.json), and loudness.json and CREDITS.txt from the raw packs.

    python3 make.py <raw folder> <public/sfx>

Needs numpy and an ffmpeg with libmp3lame. The same input gives the same bytes (with the same ffmpeg).
Nothing is written if a take breaks a bound (exit 1). TABLE must agree with src/audio/sounds.ts.
"""
import json
import re
import math
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

import numpy as np

SR = 44100
BITRATE = "80k"
THIN = {"hide-": "48k"}  # long, soft and far off, and only under a fight: the rest of the rate is not heard there
PEAK = -3.0  # dBFS, of the decoded file
OFF = 1.0  # dB, how far the loudness may be off
QUIET_START = 0.005  # s
LONGEST = 2.3  # s (the sorcerer gathers his storm)
ALL = 1_700_000  # bytes (fetched only once the player is there: gates, Phase, Berserk, shrine and cries are long)
# The temple garden's, in a file of their own: fetched only when he comes near it
GARDEN = ("garden-", "butcher-", "tower-", "winter-", "hide-", "cast-sink", "shogun-")
GARDEN_ALL = 1_477_000  # bytes (1,323 kB and 5 %: the hiding places' signs last 4 s each, and only who comes near the garden fetches them)
GARDEN_QUIET, GARDEN_LONGEST = 0.02, 4.4  # s (a sign swells for 3 s and more)
SILENCE = 10 ** (-50 / 20)  # the game looks for the start with the same threshold …
MARGIN = 0.25  # s of the round before and after it in the file of a loop: decoders may put silence first, and the game loops from inside it (engine.ts, LOOP_FROM)
LOOPS_ALL = 1_780_000  # bytes (his circle's fire: 159 kB)
SEASON_BITRATE = "48k"
SEASON_ALL = 360_000  # bytes, each of their files: they are fetched on the way
SEASON_ROUND = {"spring": 20.48, "summer": 24.48}  # s of its bed, exactly
# A bed that is all shrill noise is blurred at that rate; there is next to nothing over 11 kHz in it, so it has fewer samples and more bits for each. sound: samples per s, bits per s
FINE = {"season-summer": ("24000", "64k")}
SOFT = 10 ** (-36 / 20)  # … or with this much of the peak, if that is less

# folder: title, author, address, what else there is to say of the licence
STARNINJAS = ("20 Sword Sound Effects (Attacks and Clashes)", "StarNinjas", "https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes", "")
PACKS = {
    "starninjas-clash": STARNINJAS,
    "kenney-rpg": ("RPG Audio", "Kenney Vleugels (www.kenney.nl)", "https://kenney.nl/assets/rpg-audio", ""),
    "rubberduck-100": ("100 CC0 SFX", "rubberduck", "https://opengameart.org/content/100-cc0-sfx", ""),
}
# The warp: a puff of smoke where somebody vanishes and where he is there (the user, 26 December 2026: "if you removed the wood sound and upped the volume slightly,
# todays would be good"). Its takes are mixed beforehand from synthesised air and a little of the phase step made with OpenAI, and stay whole. Sound: the CC0 packs in it.
MIXED = {"phase-out": (), "phase-in": ()}
# The temple's gate, falling and lifting, has real iron and timber in it (CC0) besides what was made with OpenAI and synthesised. It is cut like all others.
PARTS = {"garden-temple-shut": ("kenney-rpg", "rubberduck-100"), "garden-temple-lift": ("kenney-rpg", "rubberduck-100")}
OPENAI = "openai"  # folder of what is made with OpenAI's sound generation: no CC0, named apart in the credits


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
rounds = []  # versions of what lasts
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


def whole(pack, stem):
    """One that is mixed already, with the end it was given."""
    used.setdefault(pack, set()).add(KEY)
    return unit(decode(find(pack, stem)))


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


def high(x, f):
    return biquad(x, "high", f)


# ------------------------------------------------------------------ synthesis


def hump(n, top=0.5):
    """Up and down again without a corner; `top`: where the highest point lies (0..1)."""
    x = np.linspace(0, 1, n)
    return np.where(x < top, np.sin(x / top * np.pi / 2), np.cos((x - top) / (1 - top) * np.pi / 2)) ** 2


# ------------------------------------------------------------------ the sounds: (take 0.., random) -> samples
# What he does is quiet: nothing in it knocks, clicks or rings. Phones play nothing under 300 Hz, so every step keeps some of 400 to 1500 Hz.


def blade_a(i, rng):
    return biquad(clash((2, 4, 5, 7, 8)[i]), "shelf", 7000, -6)


# The steel comes first: it is made to a plain level (dBFS), and the others are measured against it.
STEEL = ("blade-on-blade/a",)

# name/version: recipe, takes, how loud (dB to the ear against blade-on-blade/a; the steel: dBFS), length (s), fade out (s)
# made with OpenAI's sound generation: <raw folder>/openai/<sound>/<letter>/1.wav, 2.wav … Every one is a performance of its own.
# sound: letters, dB to the ear against the steel, length (s), fade out (s). One letter: the version the user chose, 24 December 2026; it is "a"
# in the game. More: still to be chosen from.
GIVEN = {
    "step-earth": ("b", -26, 0.25, 0.05),
    "step-wood": ("a", -26, 0.25, 0.05),
    "step-stone": ("b", -26, 0.25, 0.05),
    "step-snow": ("a", -24, 0.25, 0.05),
    "step-water": ("b", -13, 0.45, 0.1),
    "step-skim": ("a", -24, 0.35, 0.08),
    "sneak-earth": ("a", -32, 0.35, 0.1),
    "sneak-wood": ("a", -32, 0.35, 0.1),
    "sneak-stone": ("a", -32, 0.35, 0.1),
    "sneak-snow": ("a", -30, 0.35, 0.1),
    "rustle-sneak": ("a", -30, 0.8, 0.25),
    "rustle": ("b", -22, 0.5, 0.15),
    "sword-swish": ("c", -15, 0.22, 0.03),
    "sword-swish-heavy": ("c", -11, 0.38, 0.05),
    "hit-body": ("d", -7, 0.35, 0.08),
    "hit-body-heavy": ("d", -4, 0.42, 0.1),
    "shuriken-throw": ("b", -24, 0.15, 0.03),
    "shuriken-wood": ("a", -13, 0.16, 0.05),
    "shuriken-stone": ("b", -12, 0.14, 0.04),
    "jump": ("b", -26, 0.2, 0.05),
    "land-soft": ("b", -22, 0.25, 0.07),
    "land-hard": ("b", -15, 0.35, 0.1),
    "roll": ("b", -24, 0.5, 0.1),
    "ronin-draw": ("b", -7, 0.95, 0.02),
    "bow-draw": ("a", -8, 0.95, 0.02),
    "bow-release": ("b", -12, 0.3, 0.06),
    "arrow-pass": ("b", -12, 0.35, 0.08),
    "cast-charge": ("a", -8, 2.25, 0.02),
    "cast-light": ("b", -8, 1.25, 0.02),
    "fireball": ("b", -11, 0.65, 0.12),
    "fire-rain": ("a", -11, 1.3, 0.2),
    "fire-ring": ("b", -9, 0.5, 0.02),
    "light-throw": ("b", -13, 0.55, 0.12),
    "petal-swell": ("a", -5, 1.0, 0.02),
    "petal-wave": ("a", -8, 2.0, 0.2),
    "breath-out": ("x", -9, 1.0, 0.2),
    "phase-out": ("z", -20, 0.5, 0.05),
    "phase-in": ("z", -20, 0.5, 0.05),
    "phase-still": ("b", -20, 0.65, 0.15),
    "bar-lift": ("b", -9, 1.25, 0.2),
    "gate-swing": ("b", -12, 0.95, 0.05),
    "gate-shut": ("b", -7, 0.85, 0.2),
    "gate-open": ("b", -9, 1.5, 0.3),
    "berserk-start": ("a", -14, 0.75, 0.15),
    "breath-burst": ("x", -5, 0.9, 0.25),
    "circle-blast": ("a", -8, 0.6, 0.015),
    "circle-blast-2": ("a", -6, 0.75, 0.015),
    "circle-blast-3": ("a", -4, 0.9, 0.015),
    "shrine": ("b", -14, 1.65, 0.4),
    "cry-player": ("b", -14, 0.65, 0.1),
    "cry-king": ("a", -6, 1.45, 0.2),
    "hide-bridge": ("a", -15, 4.3, 0.1),
    "cast-sink": ("a", -18, 0.8, 0.12),
    "garden-spring-rattle": ("b", -11, 3.65, 0.1),
    "garden-spring-open": ("b", -6, 1.3, 0.25),
    "garden-spring-shut": ("b", -9, 1.3, 0.25),
    "garden-summer-open": ("b", -6, 1.7, 0.25),
    "garden-summer-shut": ("b", -9, 1.7, 0.25),
    "garden-autumn-open": ("b", -6, 1.45, 0.25),
    "garden-autumn-shut": ("b", -9, 1.45, 0.25),
    "garden-winter-open": ("b", -6, 2.85, 0.25),
    "garden-winter-shut": ("b", -9, 2.85, 0.25),
    "garden-temple-shut": ("h", -3.5, 3.2, 0.4),
    "garden-temple-lift": ("a", -7.5, 2.3, 0.4),
    "butcher-leap": ("a", -12, 1.12, 0.02),
    "butcher-land": ("a", -5, 0.65, 0.15),
    "tower-run": ("a", -12, 0.7, 0.02),
    "tower-unsheathe": ("a", -10, 0.34, 0.02),
    "winter-slide": ("a", -12, 1.0, 0.08),
    "winter-cut": ("a", -9, 0.4, 0.05),
}


# Real men's shouts, CC0 1.0: <raw folder>/voices/<sound>/<n>.wav, each a cut out of one recording, and beside it <n>.txt with whose it is. sound: (version, n) …, dB, length, fade
VOICES = {
    "tower-roar": ((("a", 1),), -7, 0.8, 0.02),
    "butcher-roar": ((("a", 1),), -6, 0.75, 0.02),
    "shogun-hmm": ((("a", 8),), -9, 1.25, 0.05),
    "berserker-roar": ((("a", 1),), -7, 1.1, 0.02),
    "heavy-roar": ((("a", 2),), -8, 1.1, 0.02),
}

# Real blades and armour, CC0 1.0, cut and levelled only: <raw folder>/real/<sound>/<letter>/<n>.wav, each with its <n>.txt. sound: letters, dB, length, fade
REAL = {
    "warn-light": ("b", -8, 0.75, 0.02),
    "warn-heavy": ("b", -4, 0.95, 0.02),
    "foe-swing": ("a", -16, 0.4, 0.02),
    "foe-swing-long": ("a", -13, 0.5, 0.02),
    "foe-swing-heavy": ("a", -9, 0.65, 0.02),
    "foe-overhead": ("a", -8, 0.55, 0.02),
    "heavy-step-earth": ("b", -16, 0.5, 0.02),
    "heavy-step-stone": ("a", -16, 0.5, 0.02),
    "heavy-step-wood": ("a", -16, 0.5, 0.02),
    "hide-wood": ("a", -13, 4.3, 0.1),
    "hide-bamboo": ("a", -15, 4.3, 0.1),
    "hide-sand": ("a", -15, 4.3, 0.1),
    "hide-ice": ("a", -13, 4.3, 0.1),
    "hide-wall": ("a", -15, 4.3, 0.1),
    "hide-wall-land": ("a", -15, 0.6, 0.05),
    "hide-wings": ("a", -15, 2.3, 0.1),
}


def real():
    for sound, (letters, aim, length, fade) in REAL.items():
        for name, v in zip("abcd", letters):
            stems = sorted((f.stem for f in (RAW / "real" / sound / v).glob("*.wav")), key=int)
            yield f"{sound}/{name}", (lambda i, rng, at=f"real/{sound}/{v}", stems=stems: raw(at, stems[i]), len(stems), aim, length, fade)


def note_of(path):
    """(title, author, page) out of the note beside a recording, which has to say that it is CC0."""
    note = path.read_text(encoding="utf-8")
    title = note.splitlines()[0].split(" — ", 1)[1].strip()
    author = re.search(r"^Author: (.+)$", note, re.M)[1].strip()
    page = re.search(r"^(?:Page|Source): (.+)$", note, re.M)[1].strip()
    licence = re.search(r"^Licence on (?:site|Freesound): (.+)$", note, re.M)[1].strip()
    if not re.match(r"(Creative Commons 0|CC0)\b", licence):
        raise SystemExit(f"{path}: {licence} is not CC0")
    if "@" in author:
        # (his name there is an e-mail address: not repeated in here, nor in the link)
        author, page = "see the address", re.sub(r"/people/[^/]+/sounds/", "/s/", page)
    return title, author, page


def voices():
    for sound, (men, aim, length, fade) in VOICES.items():
        for v, n in men:
            yield f"{sound}/{v}", (lambda i, rng, at=f"voices/{sound}", n=n: raw(at, str(n)), 1, aim, length, fade)


def named(what):
    """Whose recordings these are, for the credits."""
    whose = {}
    if what == "voices":
        files = [(f"{s}/{v}", RAW / "voices" / s / f"{n}.txt") for s, (men, *_) in VOICES.items() for v, n in men]
    elif what == "seasons":
        files = [(key, note) for key, f in season_files() for note in notes(f)]
    else:
        files = [(f"{s}/{name}", f) for s, (letters, *_) in REAL.items() for name, v in zip("abcd", letters) for f in sorted((RAW / "real" / s / v).glob("[0-9]*.txt"))]
    for key, f in files:
        keys = whose.setdefault(note_of(f), [])
        if key not in keys:
            keys.append(key)
    return whose


# What lasts, in a file of its own that the game fetches after the first: <raw folder>/openai/<sound>/<letter>/loop.wav, exactly one round whose end runs on
# into its beginning. sound: letters, dB to the ear against the steel. One letter: chosen; it is "a" in the game.
LOOPS = {
    "berserk-on": ("a", -22),
    "phase-on": ("a", -24),
    "breath-charge": ("c", -20),
    "breath-charge-2": ("a", -17),
    "breath-charge-3": ("a", -14),
    "circle-charge": ("a", -21),
    "circle-charge-2": ("a", -16.5),
    "circle-charge-3": ("a", -12),
    "stream": ("b", -29),
    "river": ("b", -29),
    "waterfall-near": ("b", -24),
    "waterfall-far": ("a", -28),
    "wind-bamboo": ("a", -35),
    "wind-leaves": ("a", -35),
    "wind-snow": ("b", -34),
    "campfire": ("a", -32),
}


# The seasons that are heard, a file for each: <raw folder>/seasons/<season>/bed.wav, exactly one round as above (or none), and the single calls <n>.wav; beside each its notes, one
# for every recording in it: <n>-<k>.txt. season: its bed, if it has one; sound -> the numbers of its takes
SEASONS = {
    "spring": ("season-spring", {"call-spring": (1, 2, 3, 4, 5, 6, 7), "call-cuckoo": (8,)}),
    # two calls each of seven birds; then dry leaves
    "summer": ("season-summer", {"call-summer": tuple(range(1, 15)), "call-leaves": (15, 16, 17)}),
    # two calls each of a shrike, a crow and a woodpecker; a jay; an owl; geese; a cricket
    "autumn": (None, {"call-autumn": (1, 2, 3, 4, 5, 6), "call-jay": (7, 8), "call-owl": (9, 10), "call-geese": (11, 12), "call-cricket": (13,)}),
}
# dB to the ear against the steel; length (s), fade out (s) of a call
SEASON_AIMS = {"season-spring": -34, "call-spring": -16, "call-cuckoo": -12, "season-summer": -34, "call-summer": -20, "call-leaves": -23,
              "call-autumn": -19, "call-jay": -20, "call-owl": -14, "call-geese": -12, "call-cricket": -24}
CALL = (5.0, 0.1)


def season_files():
    """(sound/version, its WAV) of all of them."""
    for season, (bed, calls) in SEASONS.items():
        if bed:
            yield f"{bed}/a", RAW / "seasons" / season / "bed.wav"
        for sound, takes in calls.items():
            for n in takes:
                yield f"{sound}/a", RAW / "seasons" / season / f"{n}.wav"


def notes(wav):
    """Whose recordings are in it: a note for each."""
    found = sorted(wav.parent.glob(f"{wav.stem}-[0-9]*.txt"))
    if not found:
        raise SystemExit(f"no note says whose it is: {wav}")
    return found


used_at = {}  # what is generated: sound/version -> its raw folder


def given():
    """Their rows of the table: as many takes as lie there."""
    for sound, (letters, aim, length, fade) in GIVEN.items():
        for name, v in zip("abcd", letters):
            stems = sorted((f.stem for f in (RAW / OPENAI / sound / v).glob("*.wav") if f.stem.isdigit()), key=int)
            if not stems:
                raise SystemExit(f"nothing in {OPENAI}/{sound}/{v}")
            used_at[f"{sound}/{name}"] = f"{OPENAI}/{sound}/{v}"
            for pack in MIXED.get(sound, PARTS.get(sound, ())):
                used.setdefault(pack, set()).add(f"{sound}/{name}")
            yield f"{sound}/{name}", (lambda i, rng, at=f"{OPENAI}/{sound}/{v}", stems=stems, take=whole if sound in MIXED else raw: take(at, stems[i]), len(stems), aim, length, fade)


TABLE = {
    "blade-on-blade/a": (blade_a, 5, -19, 0.3, 0.1),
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


def encode(x, folder, rate=BITRATE):
    path = folder / "take.mp3"
    fine = FINE.get(KEY.split("/")[0], (str(SR), next((r for k, r in THIN.items() if KEY.startswith(k)), rate)))
    # into a file, not a pipe: only then can ffmpeg write the header that tells decoders of the encoder's delay
    ffmpeg(
        ["-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-id3v2_version", "0", "-c:a", "libmp3lame", "-ar", fine[0], "-b:a", fine[1], str(path)],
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


def settle(x, level, by, folder, rate=BITRATE):
    """Encode, listen to the result, correct the gain by it. `by`: which measure, "level" or "ear". The peak bound comes first."""
    down = 0.0
    for _ in range(6):
        data, back = encode(x, folder, rate)
        m = measure(back)
        want = level - m[by]
        room = PEAK - 0.1 - m["peak"]
        more = min(want, room)
        down = max(0.0, want - room) if room < want else 0.0
        if m["peak"] <= PEAK and abs(more) < 0.15:
            break
        x = x * db(more)
    return data, m, down


# What can be heard within 2 s of an enemy's shout. Generated, it may not sound like a throat. (Not asked of the rest: a bell, a drop and a creaking gate have a tone too.)
BY_A_SHOUT = ("warn-", "foe-", "heavy-", "berserker-", "butcher-", "tower-", "cry-berserker", "ronin-", "winter-")


def throat(x):
    """How much a sound is like a voice, 0..1: the mean height of the peak of its own repetition between 70 and 420 Hz, over the 60 ms windows within 18 dB of
    the loudest; and its middle frequency. The user took the cleavers' scraping (0.46 at 720 Hz) for an animal's roar."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    whole = np.fft.rfft(x)
    power = np.cumsum(np.abs(whole) ** 2)
    whole[(f > 2000) | (f < 60)] = 0
    y, n = np.fft.irfft(whole, len(x)), sec(0.06)
    rows = [y[i : i + n] - y[i : i + n].mean() for i in range(0, len(y) - n, n // 2)]
    top = max((float(np.sqrt((r**2).mean())) for r in rows), default=0)
    peaks = []
    for r in rows:
        if np.sqrt((r**2).mean()) >= top * db(-18) and top:
            a = np.correlate(r, r, "full")[n - 1 :]
            peaks.append(max(a[k] / (np.sqrt((r[: n - k] ** 2).sum() * (r[k:] ** 2).sum()) + 1e-12) for k in range(SR // 420, SR // 70, 2)))
    return float(np.mean(peaks)) if peaks else 0.0, float(f[np.searchsorted(power, power[-1] / 2)])


def turn(x, aim, folder, rate=BITRATE):
    """One round of a loop -> its file, how loud it is to the ear, and how far the end is from running on into the beginning (dB under itself)."""
    n, m = len(x), sec(MARGIN)
    if n < 4 * m:
        raise SystemExit(f"{KEY}: a round of {n / SR:.1f} s is too short")
    x = high(np.concatenate([x, x, x]), 30)[n : 2 * n]  # (filtered within its own neighbours, or the filter would make a seam)
    x = x * db(aim) / ear(x)
    for _ in range(4):
        data, back = encode(np.concatenate([x[-m:], x, x[:m]]), folder, rate)
        off = aim - to_db(ear(back[m : m + n]))
        if abs(off) < 0.15:
            break
        x = x * db(off)
    at, k = sec(0.15), sec(0.1)
    a, b = back[at : at + k], back[at + n : at + n + k]
    seam = to_db(float(np.sqrt(np.mean((a - b) ** 2)))) - to_db(float(np.sqrt(np.mean(a**2))))
    return data, to_db(float(np.max(np.abs(back)))), to_db(ear(back[m : m + n])), seam


def credits():
    lines = ["Sound effects of River Ninja (first.bin), made by src/audio/tools/make.py.", "All recordings are CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); they are cut, filtered and mixed." + (" What is made with OpenAI is no recording and not under CC0: see the end." if any(folder.startswith(OPENAI + "/") for folder in used) else ""), ""]
    for pack in dict.fromkeys(PACKS.values()):  # (two folders can hold one pack)
        keys = set().union(*(used.get(folder, set()) for folder in PACKS if PACKS[folder] == pack))
        if not keys:
            continue
        title, author, url, note = pack
        lines += [f'"{title}"', f"  Author:  {author}", f"  Address: {url}", f"  Licence: CC0 1.0{note}", "  Used in: " + ", ".join(k for k in TABLE if k in keys), ""]
    for what, head in (("voices", "The voices of real men (cut and levelled, nothing else)"), ("real", "Real blades and armour (cut and levelled, nothing else)"), ("seasons", "The seasons (cut and levelled, nothing else)")):
        lines += [head]
        for (title, author, page), keys in named(what).items():
            lines += [f'"{title}"', f"  Author:  {author}", f"  Address: {page}", "  Licence: CC0 1.0", "  Used in: " + ", ".join(keys), ""]
    raws = set().union(*used.values())
    apart = set().union(*(keys for folder, keys in used.items() if folder.startswith(OPENAI + "/")))
    lines += ["Synthesised by the script"]
    lines += ["  Wholly:  " + (", ".join(k for k in TABLE if k in made and k not in raws) or "none")]
    lines += ["  In part: " + (", ".join(k for k in TABLE if k in made and k in raws - apart) or "none")]
    if apart:
        lines += ["", "Made with OpenAI", "  AI-generated sound effects using OpenAI Sound via Codex, 2026-12-24 UTC: cloth-wrapped footfalls; fabric, straw, rope and paper; shallow water and drops; the air of blades, fans, cuffs and puffs; leaves and stalks; blades, whetstones, bows and arrows; flames, embers, kindling, petals, paper, glass and silk; pressed and rolling cloth; darts on wood and steel points on stone; stream, river, waterfalls, wind in bamboo, leaves and snow, and camp fire. Cut, layered, filtered and level-matched for River Ninja.", "  Licence: NOT CC0. No licence for further use is granted here.", "  Terms:   https://openai.com/policies/terms-of-use/ and https://openai.com/policies/service-terms/", "  Used in: " + ", ".join(k for k in [*TABLE, *rounds] if k in apart), "  Only in part: " + ", ".join(f"{n}/a" for n in [*MIXED, *PARTS]) + ", mixed with the CC0 recordings named above and with synthesised air"]
    return "\n".join(lines) + "\n"


def main():
    global RAW, KEY
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    RAW, out = Path(sys.argv[1]), Path(sys.argv[2])
    TABLE.update(given())
    TABLE.update(voices())
    TABLE.update(real())
    packs = {"first": (bytearray(), {}), "garden": (bytearray(), {})}
    loudness = {}
    steel = 0.0  # blade-on-blade/a to the ear, dBFS
    wrong = []
    seen = {}

    def take(x, i, level, length, fade, loud, by, folder, rate=BITRATE, far=False):
        data, m, down = settle(finish(x, level, length, fade, loud), level, by, folder, rate)
        note = f"  turned down {down:.1f} dB for its peak" if down > 0.15 else ""
        name = f"{KEY} take {i + 1}"
        if m["peak"] > PEAK:
            wrong.append(f"{name}: peak {m['peak']:.1f} dBFS")
        if abs(m[by] - level) > OFF and not note:
            wrong.append(f"{name}: {by} {m[by]:.1f} instead of {level:.1f} dBFS")
        if m["start"] > (GARDEN_QUIET if far else QUIET_START):
            wrong.append(f"{name}: {m['start'] * 1000:.1f} ms of silence at the start")
        if m["length"] > (GARDEN_LONGEST if far else max(LONGEST, length + 0.05)):
            wrong.append(f"{name}: {m['length']:.2f} s long")
        if data in seen:
            wrong.append(f"{name}: the same as {seen[data]}")
        seen[data] = name
        return data, m, note

    def lasting(x, aim, folder, rate=BITRATE):
        data, peak, loud, seam = turn(x, steel + aim, folder, rate)
        print(f"{KEY:<22} loop {len(x) / SR:>6.2f} s{peak:>8.1f}{loud - steel:>8.1f}   seam {seam:.0f} dB{len(data):>8}")
        if peak > PEAK:
            wrong.append(f"{KEY}: peak {peak:.1f} dBFS")
        if abs(loud - steel - aim) > OFF:
            wrong.append(f"{KEY}: {loud - steel:.1f} instead of {aim} dB")
        if seam > -12:
            wrong.append(f"{KEY}: its end does not run on into its beginning ({seam:.0f} dB)")
        loudness[KEY] = {"db": round(loud - steel, 1) + 0.0}
        return data

    def line(i, m, size, note):
        print(f"{KEY:<22}{i + 1:>5}{m['length'] * 1000:>6.0f} ms{m['peak']:>8.1f}{m['level']:>8.1f}{m['ear'] - steel:>8.1f}{m['start'] * 1000:>5.1f} ms{m['end'] * 1000:>5.0f} ms{size:>8}{note}")

    print("ear: dB to the ear, against blade-on-blade/a")
    print(f"{'name':<22}{'take':>5}{'length':>9}{'peak':>8}{'level':>8}{'ear':>8}{'start':>8}{'end':>8}{'bytes':>8}")
    with tempfile.TemporaryDirectory() as tmp:
        for KEY, (recipe, takes, aim, length, fade) in TABLE.items():
            plain = KEY in STEEL
            loud, by, level = (loudest, "level", aim) if plain else (ear, "ear", steel + aim)
            blob, index = packs["garden" if KEY.startswith(GARDEN) else "first"]
            far = blob is packs["garden"][0]
            index[KEY] = []
            rows = []
            for i in range(takes):
                rng = np.random.Generator(np.random.PCG64(zlib.crc32(f"{KEY}/{i}".encode())))
                data, m, note = take(recipe(i, rng), i, level, length, fade, loud, by, Path(tmp), far=far)
                rows.append((i, m, len(data), note))
                index[KEY].append([len(blob), len(data)])
                blob += data
            mean = sum(m["ear"] for _, m, _, _ in rows) / takes
            if KEY == STEEL[0]:
                steel = mean
            loudness[KEY] = {"db": round(mean - steel, 1) + 0.0}
            made = sorted((RAW / used_at[KEY]).glob("*.wav")) if KEY in used_at else []
            if made and KEY.startswith(BY_A_SHOUT):
                like, middle = np.mean([throat(decode(f)) for f in made if f.stem.isdigit()], axis=0)
                if like >= 0.4 and middle < 1500:
                    wrong.append(f"{KEY}: generated, and it sounds like a throat ({like:.2f} at {middle:.0f} Hz)")
            for row in rows:
                line(*row)
    print("\nto the ear, mean of the takes")
    for key, row in loudness.items():
        print(f"{key:<22}{row['db']:>8.1f}")
    for name, limit in (("first", ALL), ("garden", GARDEN_ALL)):
        blob, index = packs[name]
        print(f"{name}: {sum(len(v) for v in index.values())} takes, {len(blob) / 1000:.0f} kB")
        if len(blob) > limit:
            wrong.append(f"{len(blob)} bytes in {name}.bin, {limit} allowed")
    turns, whole = {}, b""
    with tempfile.TemporaryDirectory() as tmp:
        for sound, (letters, aim) in LOOPS.items():
            for name, v in zip("abcd", letters):
                KEY = f"{sound}/{name}"
                x = decode(RAW / OPENAI / sound / v / "loop.wav")
                used.setdefault(f"{OPENAI}/{sound}/{v}", set()).add(KEY)
                rounds.append(KEY)
                data = lasting(x, aim, Path(tmp))
                turns[KEY] = [[len(whole), len(data), round(len(x) / SR, 5)]]
                whole += data
    if len(whole) > LOOPS_ALL:
        wrong.append(f"{len(whole)} bytes of loops, {LOOPS_ALL} allowed")
    seasons = {}
    with tempfile.TemporaryDirectory() as tmp:
        for season, (bed, calls) in SEASONS.items():
            at, table, data = f"seasons/{season}", {}, b""
            if bed:
                KEY = f"{bed}/a"
                x = decode(find(at, "bed"))
                if len(x) != sec(SEASON_ROUND[season]):
                    wrong.append(f"{KEY}: {len(x)} samples, its round has to have {sec(SEASON_ROUND[season])}")
                data = lasting(x, SEASON_AIMS[bed], Path(tmp), SEASON_BITRATE)
                table[KEY] = [[0, len(data), round(len(x) / SR, 5)]]
            for sound, takes in calls.items():
                KEY = f"{sound}/a"
                aim, ears, table[KEY] = SEASON_AIMS[sound], [], []
                for i, n in enumerate(takes):
                    x = raw(at, str(n))
                    one, m, note = take(x, i, steel + aim, *CALL, ear, "ear", Path(tmp), SEASON_BITRATE)
                    line(i, m, len(one), note + (f"  cut, it was {len(x) / SR:.1f} s" if len(x) > sec(CALL[0]) else ""))
                    ears.append(m["ear"] - steel)
                    table[KEY].append([len(data), len(one)])
                    data += one
                loudness[KEY] = {"db": round(sum(ears) / len(ears), 1) + 0.0}
            print(f"{season}: {len(data)} bytes")
            if len(data) > SEASON_ALL:
                wrong.append(f"{season}: {len(data)} bytes, {SEASON_ALL} allowed")
            seasons[season] = (table, data)
    if wrong:
        print("\nNothing written:\n  " + "\n  ".join(wrong), file=sys.stderr)
        raise SystemExit(1)
    told = credits()  # (before anything is written: a note may be missing)
    out.mkdir(parents=True, exist_ok=True)
    for name, (blob, index) in packs.items():
        (out / f"{name}.bin").write_bytes(bytes(blob))
        (out / f"{name}.json").write_text(json.dumps(index, separators=(",", ":")) + "\n", encoding="utf8")
    if turns:
        (out / "loops.bin").write_bytes(whole)
        (out / "loops.json").write_text(json.dumps(turns, separators=(",", ":")) + "\n", encoding="utf8")
    for season, (table, data) in seasons.items():
        (out / f"{season}.bin").write_bytes(data)
        (out / f"{season}.json").write_text(json.dumps(table, separators=(",", ":")) + "\n", encoding="utf8")
    (out / "loudness.json").write_text(json.dumps(loudness, indent=1) + "\n", encoding="utf8")
    (out / "CREDITS.txt").write_text(told, encoding="utf8")


if __name__ == "__main__":
    main()
