import json, math
d = json.load(open('study/leg4-main.json'))
T = d['terrain']; ox, oz, cs, C, R = T['originX'], T['originZ'], T['cellSize'], T['cols'], T['rows']; H = T['heights']
def h(x, z):
    fx = (x - ox) / cs; fz = (z - oz) / cs
    i = max(0, min(C - 2, int(fx))); j = max(0, min(R - 2, int(fz))); tx = fx - i; tz = fz - j
    g = lambda a, b: H[b * C + a]
    return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - tz) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * tz
def slope(x, z):
    e = 0.5; gx = (h(x + e, z) - h(x - e, z)) / (2 * e); gz = (h(x, z + e) - h(x, z - e)) / (2 * e)
    return math.degrees(math.atan(math.hypot(gx, gz)))
