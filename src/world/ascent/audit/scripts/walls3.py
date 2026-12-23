import runpy,io,contextlib,collections,sys,json
with contextlib.redirect_stdout(io.StringIO()): W=runpy.run_path('/Users/scott/workspace/river-ninja-arena-audit-out/hole/walls2.py')
d,R,court,facts,name,band,height,foe=[W[k] for k in ('d','R','court','facts','name','band','height','foe')]
ORDER=[['court of fort 1'],['court of fort 2'],['court of fort 3'],['court of barred gate 1','court of barred gate 11','court of barred gate 12'],['court of barred gate 2','court of barred gate 13'],['court of barred gate 3'],['court of barred gate 4','court of barred gate 14'],['court of barred gate 5'],['court of barred gate 6','court of barred gate 15'],['court of fort 4','court of barred gate 8']]
rank={c:i for i,v in enumerate(ORDER) for c in v}
def rk(g): return max([rank[c] for c in court(g) if c in rank] or [-1])
# where he stands, by place: the first court he is before (a top of its own has no ground): the ranks of what lies round him, else by z
def zrank(z): return -1 if z<-160 else 0 if z<252.5 else 1 if z<541 else 2 if z<787.8 else 3 # (a ground without a court: the last court he is certainly past)
def own(r):
    k=max([rk(r['own'])]+[rk(g) for g in r['around']]); return k if k>=0 else zrank(r['stand'][2])
# a higher wall right behind the one he gets onto: it, not the low one, is what shuts the court (it is listed itself, from the low one's top as well)
BOX={}; FARS=collections.defaultdict(set)
for r in W['ALL']: BOX[r['wall']]=(r['box'],max(r['top'],r['highest']),r['tag']); FARS[r['wall']].add(r['far'])
def hits(b,x0,z0,x1,z1):
    t0,t1=0.0,1.0
    for a,q,lo,hi in ((x0,x1,b[0],b[3]),(z0,z1,b[2],b[5])):
        d=q-a
        if abs(d)<1e-9:
            if a<lo or a>hi: return False
            continue
        u,v=(lo-a)/d,(hi-a)/d; t0=max(t0,min(u,v)); t1=min(t1,max(u,v))
    return t0<t1
def higher(r):
    b=r['box']; x,y,z=r['stand']; px=max(b[0],min(b[3],x)); pz=max(b[2],min(b[5],z)); n=((px-x)**2+(pz-z)**2)**.5 or 1; ex,ez=px+(px-x)/n*15,pz+(pz-z)/n*15; T=max(r['top'],r['highest'],y)
    for w,(q,top,tag) in BOX.items():
        if w!=r['wall'] and top>T+1 and r['far'] in FARS[w] and hits(q,px,pz,ex,ez): return w
    return None
P=collections.defaultdict(list); back=blind=low=0
for r in R:
    f=rk(r['far'])
    if f<0 or band(r)=='ok': continue
    if f<=own(r): back+=1; continue
    if not r['sight']: blind+=1; continue
    if higher(r): low+=1; continue
    P[(f,r['wall'])].append(r)
print('rows below the limits: back or the same court',back,'| behind something higher',blind,'| a higher wall right behind it',low,'| forward and open to the sky:',sum(map(len,P.values())),'rows,',len(P),'walls')
last=None
for (f,w),v in sorted(P.items(),key=lambda q:(q[0][0],min(q[1],key=height)['box'][2])):
    if f!=last: print('\n== INTO',' / '.join(c.replace('court of ','') for c in ORDER[f])); last=f
    r=min(v,key=lambda r:(height(r),r['dist'])); b=r['box']; e=foe(r)
    print(f"  {band(r):11s} #{w} {r['tag']} x {b[0]:.1f}..{b[3]:.1f} z {b[2]:.1f}..{b[5]:.1f} top {r['top']} over it {r['highestTag']} {r['highest']} {'sheds' if r['highestSheds'] else 'holds'} | from {r['stand']} on {r['on']} | up {round(height(r),2)} dist {r['dist']} | own {name(r['own'])[:60]} rank {own(r)}{' FOE '+str(e) if e else ''} | rows {len(v)}")
