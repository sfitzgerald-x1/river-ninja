import json, math, collections
d=json.load(open('study/leg4-main.json'))
t=d['terrain']; C,R,cs,ox,oz=t['cols'],t['rows'],t['cellSize'],t['originX'],t['originZ']
H=lambda i,j: t['heights'][j*C+i]
def h(x,z):
    fx=(x-ox)/cs; fz=(z-oz)/cs; i=max(0,min(C-2,int(math.floor(fx)))); j=max(0,min(R-2,int(math.floor(fz)))); u=fx-i; v=fz-j
    return (H(i,j)*(1-u)+H(i+1,j)*u)*(1-v)+(H(i,j+1)*(1-u)+H(i+1,j+1)*u)*v
print("ROAD (layout LEG4_ROAD, in order):")
road=[]
for p in d['road4']:
    zs=[q[2] for q in p['pts']]; ys=[q[1] for q in p['pts']]
    L=sum(math.hypot(b[0]-a[0],b[2]-a[2]) for a,b in zip(p['pts'],p['pts'][1:]))
    print(f"  {p['id']:22s} z {min(zs):6.0f}…{max(zs):4.0f}  y {ys[0]:5.1f}→{ys[-1]:5.1f}  w {p['w']}  {L:5.0f} m{'  (stairs)' if p['stairs'] else ''}")
    for q in p['pts']:
        if not road or math.hypot(road[-1][0]-q[0],road[-1][2]-q[2])>0.05: road.append(q)
# arc
arc=[0]
for a,b in zip(road,road[1:]): arc.append(arc[-1]+math.hypot(b[0]-a[0],b[2]-a[2]))
print(f"  total road {arc[-1]:.0f} m from (22, 562) to the hall's floor (0, 856)")
# sample
samp=[]
for k in range(len(road)-1):
    a,b=road[k],road[k+1]; L=math.hypot(b[0]-a[0],b[2]-a[2]); n=max(1,int(L))
    for s in range(n): u=s/n; samp.append((arc[k]+u*L, a[0]+(b[0]-a[0])*u, a[2]+(b[2]-a[2])*u))
samp.append((arc[-1],road[-1][0],road[-1][2]))
en=[e for e in d['enemies'] if e['z']>=540 and e['cls']!='shogun' and e['z']<830]
RAD=30
cov=[any(math.hypot(e['x']-x,e['z']-z)<=RAD for e in en) for (_,x,z) in samp]
gaps=[];start=None
for (a,x,z),c in zip(samp,cov):
    if not c and start is None: start=(a,z)
    if c and start is not None: gaps.append((start,(a,z))); start=None
if start is not None: gaps.append((start,(samp[-1][0],samp[-1][2])))
print(f"\nROAD WITH NO ENEMY SPAWN WITHIN {RAD} m (the Shogun excluded), longest first:")
for (a0,z0),(a1,z1) in sorted(gaps,key=lambda g:-(g[1][0]-g[0][0])): print(f"  {a1-a0:5.0f} m of road: arc {a0:4.0f}…{a1:4.0f} (z {z0:.0f} → {z1:.0f})")
print("\nENEMY SPAWNS (leg 4 band, z ≥ 540):")
for e in sorted([e for e in d['enemies'] if e['z']>=540],key=lambda e:e['z']):
    k=min(range(len(samp)),key=lambda i:math.hypot(samp[i][1]-e['x'],samp[i][2]-e['z']))
    grp={v:k2 for k2,v in d['groups'].items()}.get(e['g'],e['g'])
    print(f"  {e['id']:5d} {e['cls']:8s} group {grp}  ({e['x']:.1f}, {e['y']:.1f}, {e['z']:.1f})  {math.hypot(samp[k][1]-e['x'],samp[k][2]-e['z']):4.1f} m off the road at arc {samp[k][0]:.0f}")
# edges round the hall
b=d['bounds']; hall=(0,848); door=(0,836.25); shrine=[c for c in d['checkpoints'] if c['name']=='Temple walk shrine'][0]
print(f"\nTHE LEVEL ENDS: bounds x {b['min']['x']}…{b['max']['x']}, z ≤ {b['max']['z']} (terrain to z {oz+(R-1)*cs})")
for n,(x,z) in [('the hall (fort 4, x −19…19, z 835…861; door (0, 836.25))',(0,861)),('Temple walk shrine',(shrine['x'],shrine['z']))]:
    print(f"  {n}: to the north edge {b['max']['z']-z:.0f} m, west {x-b['min']['x']:.0f} m, east {b['max']['x']-x:.0f} m")
# terrain profile north of the hall and round it
print("  ground heights at the north edge (z 888):", ' '.join(f"x{x}:{h(x,888):.0f}" for x in range(-150,151,25)))
print("  ground heights along z 870:", ' '.join(f"x{x}:{h(x,870):.0f}" for x in range(-150,151,25)))
print("  ground heights along x 0 north of the hall:", ' '.join(f"z{z}:{h(0,z):.1f}" for z in range(856,891,4)))
# flood: walkable from the hall's forecourt (26, 820) at y 78: neighbour step ≤ 1.4 m per 2 m (≈ 35°), ignoring solids
start=(int(round((26-ox)/cs)),int(round((820-oz)/cs)))
seen={start};q=collections.deque([start])
while q:
    i,j=q.popleft()
    for di,dj in ((1,0),(-1,0),(0,1),(0,-1)):
        a,c=i+di,j+dj
        if 0<=a<C and 0<=c<R and (a,c) not in seen and abs(H(a,c)-H(i,j))<=1.4 and oz+c*cs>=700:
            seen.add((a,c)); q.append((a,c))
edgeN=[(ox+i*cs,oz+j*cs,H(i,j)) for (i,j) in seen if oz+j*cs>=b['max']['z']-4]
edgeW=[(ox+i*cs,oz+j*cs,H(i,j)) for (i,j) in seen if ox+i*cs<=b['min']['x']+4]
edgeE=[(ox+i*cs,oz+j*cs,H(i,j)) for (i,j) in seen if ox+i*cs>=b['max']['x']-4]
print(f"  WALKABLE FROM THE HALL's FORECOURT (terrain only, ≤ 35° per cell, z ≥ 700): {len(seen)} cells; reaching within 4 m of the north edge: {len(edgeN)} cells", (f"x {min(p[0] for p in edgeN):.0f}…{max(p[0] for p in edgeN):.0f}, ground {min(p[2] for p in edgeN):.0f}…{max(p[2] for p in edgeN):.0f}" if edgeN else ''), f"; west edge {len(edgeW)}; east edge {len(edgeE)}", (f"(z {min(p[1] for p in edgeE):.0f}…{max(p[1] for p in edgeE):.0f})" if edgeE else ''))
json.dump({'seen':[(ox+i*cs,oz+j*cs) for (i,j) in seen]},open('study/walkable.json','w'))
