import runpy,io,contextlib,collections
with contextlib.redirect_stdout(io.StringIO()): X=runpy.run_path('/Users/scott/workspace/river-ninja-arena-audit-out/hole/walls3.py')
W=X['W']; P=X['P']; R=X['R']; facts=X['facts']; court=X['court']; name=X['name']; band=X['band']; height=X['height']; foe=X['foe']; own=X['own']; higher=X['higher']; ORDER=X['ORDER']; rk=X['rk']
earned=lambda r: bool(facts(r['own']))
def line(r,n): b=r['box']; e=foe(r); return f"  {band(r):11s} #{r['wall']} {r['tag']} x {b[0]:.1f}..{b[3]:.1f} z {b[2]:.1f}..{b[5]:.1f} | highest over it {r['highestTag'] or 'ground'} {r['highest']} {'sheds' if r['highestSheds'] else 'holds'} | from {r['stand']} on {r['on']} | up {round(height(r),2)} dist {r['dist']}{' FOE '+str(e) if e else ''} | {r['by'][:1]} | rows {n}"
A=collections.defaultdict(list); rest=collections.Counter()
for (f,w),v in P.items():
    g=[r for r in v if earned(r)]
    if g: A[f].append((min(g,key=lambda r:(height(r),r['dist'])),len(g)))
    for r in v:
        if not earned(r): rest[(f,name(r['own'])[:70])]+=1
print('##### FROM GROUND HE MAY BE ON, FORWARD INTO A COURT, NOTHING HIGHER BEHIND')
for f in sorted(A):
    print('== INTO',' / '.join(c.replace('court of ','') for c in ORDER[f]),len(A[f]),'walls'); small=[q for q in A[f] if height(q[0])<1.2]; print('   steps, stones and drops under 1.2 m:',len(small),dict(collections.Counter(q[0]['tag'] for q in small).most_common(8)))
    for r,n in sorted(A[f],key=lambda q:q[0]['box'][2]):
        if height(r)>=1.2: print(line(r,n))
print('##### places he would first have to get to:'); [print('  ',k,n) for k,n in rest.most_common(24)]
print('##### PAST A SEAL onto a further road, from ground he may be on')
Q=collections.defaultdict(list)
for r in R:
    if rk(r['far'])>=0 or band(r)=='ok' or not r['sight'] or not earned(r): continue
    a={w for w in facts(r['own']) if w.startswith('road')}; b={w for w in facts(r['far']) if w.startswith('road')}
    if b-a and (r['own'],r['far'])[0]!=r['far'] and not higher(r): Q[(name(r['own'])[:60],name(r['far'])[:60])].append(r)
for k,v in Q.items():
    w={}
    for r in v:
        if r['wall'] not in w or height(r)<height(w[r['wall']]): w[r['wall']]=r
    print(' *',k,'|',len(w),'walls'); [print(line(r,1)) for r in sorted(w.values(),key=height)[-3:]]
SH={r['wall']:(r['by'],r['box'],r['tag']) for r in W['ALL'] if r['wall']>=970000}
with contextlib.redirect_stdout(io.StringIO()): B=runpy.run_path('/Users/scott/workspace/river-ninja-arena-audit-out/hole/bounce.py')
def d(p,b): return (max(b[0]-p[0],p[0]-b[3],0)**2+max(b[2]-p[2],p[2]-b[5],0)**2)**.5
print('##### BOUNCE: spots with something shut behind, by place, and the nearest seal, gate or door (boxes known:',len(SH),')')
C=collections.defaultdict(list)
for r in B['B']:
    if B['shut'](r): C[(round(r['stand'][0]/25),round(r['stand'][2]/25))].append(r)
for k,v in C.items():
    s=v[0]['stand']; m=min((round(d(s,b),1),t) for _,b,t in SH.values()); print('  ',len(v),'spots near',s,'up',min(r['up'] for r in v),'..',max(r['up'] for r in v),'| tops',sorted({r['topBy'] for r in v}),'| enemies',{(e['id'],e['cls'],e['post']) for r in v for e in r['walk'][:1]},'| nearest shut thing',m)
