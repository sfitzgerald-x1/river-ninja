import json,collections,runpy,sys,io,contextlib
with contextlib.redirect_stdout(io.StringIO()): W=runpy.run_path('/Users/scott/workspace/river-ninja-arena-audit-out/hole/walls2.py')
d=W['d']; name=W['name']; court=W['court']; facts=W['facts']
print('launchable enemies',len(d['lights']),dict(collections.Counter(c for _,c,_ in d['lights'])),'| without a ground of their own',[i for i,_,n in d['lights'] if not n]); B=[r for r in d['bounce'] if r['stand'][2]<W['GOES']]; print('from the garden gate on, left out:',len(d['bounce'])-len(B)); print('plain tops 8.2 to 8.7 m, spots',len(B))
def shut(r): return [g for g in r['far'] if (court(g)-court(r['own'])) or any(w.startswith('road') and w not in facts(r['own']) for w in facts(g))]
for t,sel in (('ENEMY WALKS THERE',[r for r in B if r['walk']]),('only a post within 30 m, not joined on foot',[r for r in B if not r['walk'] and r['near']]),('no enemy',[r for r in B if not r['walk'] and not r['near']])):
    v=[r for r in sel if shut(r)]; P=collections.defaultdict(list); [P[(r['wall'],r['own'])].append(r) for r in v]; print('\n##',t,'| spots',len(sel),'| with something shut behind',len(v),'| walls',len(P))
    for k,w in P.items():
        r=min(w,key=lambda r:(not r['sight'],r['up'])); print('  ',r['wall'],r['tag'],'top',r['top'],'by',r['topBy'],'| from',r['stand'],'on',r['on'],'| up',r['up'],'dist',r['dist'],'' if r['sight'] else 'NO SIGHT','| enemies on foot',r['walkN'],r['walk'][:2],'near',r['near'][:2],'| on',name(r['own']),'| behind',[name(g) for g in shut(r)][:3],'| spots',len(w))
