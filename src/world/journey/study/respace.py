# Run from the repository root: python3 src/world/journey/study/respace.py
# Respace World Art's cemetery layout so no two solids taller than 1.2 m stand 0.5–1.4 m apart (box to box), each pair
# moved apart to ≥ 1.45 or together to ≤ 0.45, whichever is nearer; trails ≥ 0.55 m clear; x max ≤ 26.45; z min ≥ 481.
import json, math, sys
d = json.load(open('src/world/journey/study/layout-field2.json'))
H = [dict(k='haka', i=i, x=r[0], z=r[1], hw=(r[4]-0.036)/2, hd=0.403/2, r=r) for i, r in enumerate(d['haka'])]
Lt = [dict(k='lantern', i=i, x=r[0], z=r[1], hw=0.46, hd=0.46, r=r) for i, r in enumerate(d['lantern'])]
J = [dict(k='jizo', i=i, x=r[0], z=r[1], hw=0.33, hd=0.33, r=r) for i, r in enumerate(d['jizo'])]
# the three trees' trunk columns (radius at + 1 m), FIXED: World Art's trees do not move
TR = [dict(k='trunk', i=0, x=20.75, z=501, hw=0.707, hd=0.707, fixed=True), dict(k='trunk', i=1, x=-1.8, z=514.8, hw=0.371, hd=0.371, fixed=True), dict(k='trunk', i=2, x=9, z=487.95, hw=0.241, hd=0.241, fixed=True)]
P = H + Lt + J + TR
orig = {(p['k'], p['i']): (p['x'], p['z']) for p in P}
paths = [pt for path in d['paths'] for pt in path]
def gap(a, b):
    gx = abs(a['x']-b['x']) - (a['hw']+b['hw']); gz = abs(a['z']-b['z']) - (a['hd']+b['hd'])
    return max(gx, gz), ('x' if gx >= gz else 'z')
def trail_clear(p):
    m = 9
    for (x, z) in paths:
        dx = max(abs(x-p['x']) - p['hw'], 0); dz = max(abs(z-p['z']) - p['hd'], 0)
        m = min(m, math.hypot(dx, dz))
    return m
def ok_bounds(p):
    if p.get('fixed'): return False
    ox, oz = orig[(p['k'], p['i'])]
    return p['x'] + p['hw'] <= 26.45 and p['z'] - p['hd'] >= 481.0 and math.hypot(p['x'] - ox, p['z'] - oz) <= 0.45 + 1e-9
for it in range(60):
    bad = []
    for i in range(len(P)):
        for k in range(i+1, len(P)):
            g, ax = gap(P[i], P[k])
            if 0.5 <= g <= 1.4: bad.append((i, k, g, ax))
    if not bad: break
    for i, k, g, ax in bad:
        a, b = P[i], P[k]
        g, ax = gap(a, b)
        if not (0.5 <= g <= 1.4): continue
        # nearer side: close to 0.45 or open to 1.45
        delta = (0.45 - g) if (g - 0.45) < (1.45 - g) else (1.45 - g)
        s = 1 if (b[ax] - a[ax]) >= 0 else -1
        for p, sign in ((a, -s), (b, s)):
            old = p[ax]; p[ax] += sign * delta / 2
            if not ok_bounds(p) or trail_clear(p) < 0.55: p[ax] = old  # this one can't move: the other takes it all
        if 0.5 <= gap(a, b)[0] <= 1.4:
            for p, sign in ((b, s), (a, -s)):
                old = p[ax]; p[ax] += sign * delta / 2
                if not ok_bounds(p) or trail_clear(p) < 0.55: p[ax] = old
                elif not (0.5 <= gap(a, b)[0] <= 1.4): break
# (one pair the iteration could not part within 0.45 m: haka 63 back to its drawn x, 0.447 m north)
h63 = next(p for p in P if p['k'] == 'haka' and p['i'] == 63)
h63['x'], h63['z'] = orig[('haka', 63)][0], orig[('haka', 63)][1] + 0.447
remaining = [(P[i]['k'], P[k]['k'], round(gap(P[i], P[k])[0], 2)) for i in range(len(P)) for k in range(i+1, len(P)) if 0.5 <= gap(P[i], P[k])[0] <= 1.4]
moves = []
for p in P:
    if p.get('fixed'): continue
    ox, oz = orig[(p['k'], p['i'])]
    dm = math.hypot(p['x']-ox, p['z']-oz)
    if dm > 1e-6: moves.append((p['k'], p['i'], round(ox, 3), round(oz, 3), round(p['x'], 3), round(p['z'], 3), round(dm, 3)))
print('iterations', it, 'remaining pairs', len(remaining), remaining[:5])
print('moved', len(moves), 'max move', max((m[6] for m in moves), default=0), 'min trail clearance', round(min(trail_clear(p) for p in P), 3))
print('bounds ok', all(ok_bounds(p) for p in P if not p.get('fixed')))
out = {k: [list(r) for r in d[k]] for k in ('walls', 'haka', 'lantern', 'jizo')}
for p in P:
    if p.get('fixed'): continue
    out[p['k']][p['i']][0] = round(p['x'], 4)
    out[p['k']][p['i']][1] = round(p['z'], 4)
out['trees'] = [[pl[0][0], pl[0][1], pl[0][2]] for pl in []]
json.dump({'placement': out, 'moves': moves}, open('src/world/journey/study/placement.json', 'w'))
