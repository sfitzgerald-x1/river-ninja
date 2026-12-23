import json,collections,sys
d=json.load(open('/Users/scott/workspace/river-ninja-arena-audit-out/hole/out15/walls-s1.json')); G={g['g']:g for g in d['grounds']}; GOES=832.6 # (the Lead 44fa92bf: from the garden gate on the palace is rebuilt: such rows are only counted)
ALL=d['rows']; R=[r for r in ALL if min(r['stand'][2],r['box'][2])<GOES]; print('rows from the garden gate on, left out:',len(ALL)-len(R)); PLAIN=8.2; SHED=9.9; FEET=6.4; CLIMB=6.7
# (the Lead, 4e643ce4; Movement Audit, main 250045f5: his feet get 6.33 m up in one flight, beside a wall, in an inner corner and between walls 1.5 to 6 m apart, with
#  and without Phase; a plain edge he gets onto up to 6.7 m, 6.8 to 8.8 m 0 of 158,254. A ROW is a plain edge under 8.2 m or a shedding top under 9.9 m.
#  Any top, ledge or ENEMY touched on the way starts a NEW COUNT: rows with an enemy's post or patrol before the wall are marked FOE.)
def height(r): return max(r['up'],r['upTop'])
def lim(r): return SHED if r['highestSheds'] or r['sheds'] else PLAIN
def band(r): return 'REACH' if height(r)<=(FEET if r['highestSheds'] or r['sheds'] else CLIMB) else 'THIN MARGIN' if height(r)<lim(r) else 'ok'
def points(e):
    v=[]
    def walk(o):
        if isinstance(o,dict):
            if all(k in o for k in 'xyz'): v.append((o['x'],o['y'],o['z']))
            else: [walk(q) for q in o.values()]
        elif isinstance(o,list): [walk(q) for q in o]
    walk([e.get('pos'),e.get('patrol')]); return v # (posts and patrols; one who has seen him runs elsewhere: not covered)
FOES=[(e.get('id'),e.get('kind') or e.get('type') or e.get('cls'),p) for e in d['enemies'] for p in points(e)]
def foe(r):
    b=r['box']; sx,sy,sz=r['stand']; best=None
    for i,k,(x,y,z) in FOES:
        px=max(b[0],min(b[3],x)); pz=max(b[2],min(b[5],z)); q=((x-px)**2+(z-pz)**2)**.5
        same=((x-px)*(sx-max(b[0],min(b[3],sx)))+(z-pz)*(sz-max(b[2],min(b[5],sz))))>0
        if q<=13 and same and -4<=y-sy<=8 and (best is None or q<best[2]): best=(i,k,round(q,1))
    return best
def facts(g): return G[g]['facts'] if g in G else {}
def court(g): return {w for w in facts(g) if w.startswith('court')}
def name(g):
    f=facts(g); k=(['START'] if 'START' in f else [])+sorted(court(g))+[w for w in f if w.startswith('road')]
    return 'a top of its own' if g<0 else f"#{g} [{', '.join(k[:4]) or 'unnamed at '+str(G[g]['at'])}{' ..' if len(k)>4 else ''}]"
known=lambda r:set().union(court(r['own']),*[court(g) for g in r['around']])
def into(r): return sorted(court(r['far'])-known(r))
def past(r): return any('seal' in n for n,_ in r['by']) and {w for w in facts(r['far']) if w.startswith('road')}-{w for w in facts(r['own']) if w.startswith('road')}
print('rows',len(R),'walls looked at',d['walls'])
print('CONTROLS'); 
for t,c in (('#2160 -> the yard north wall',[r for r in R if r['on'].endswith(' 2160') and r['wall'] in (2163,2164,2458,2459,2830,2831,2834,2835)]),('#2167 (no platform since #582)',[r for r in R if r['on'].endswith(' 2167')]),('lane south wall from the merlons',[r for r in R if abs(r['stand'][2]-818.7)<.3 and abs(r['stand'][1]-71.7)<.2 and r['box'][2]>=821.5]),('the King wall at fort 1 (tags)',[r for r in R if 'king' in r['tag']])):
    print('  ',t,len(c),[(r['wall'],r['tag'],r['upTop'],r['stand']) for r in sorted(c,key=lambda r:r['upTop'])[:3]])
for title,sel in (('INTO A SHUT COURT',[r for r in R if into(r)]),('PAST A SEAL onto another stretch of road',[r for r in R if not into(r) and past(r)])):
    P=collections.defaultdict(list)
    for r in sel: P[(tuple(into(r)) or ('past '+r['by'][0][0],),r['wall'])].append(r)
    low=[(k,min(v,key=lambda r:(max(r['up'],r['upTop']),r['dist']))) for k,v in P.items()]
    print('\n########',title,'| rows',len(sel),'| walls',len(P),'| walls that are a row:',sum(band(r)!='ok' for _,r in low),'| of them with an enemy before them:',sum(band(r)!='ok' and foe(r) is not None for _,r in low))
    by=collections.defaultdict(list)
    for (c,w),r in low: by[c].append(r)
    for c in sorted(by):
        v=sorted(by[c],key=lambda r:-max(r['up'],r['upTop'])); print('==',', '.join(c),'|',len(v),'walls |',dict(collections.Counter(band(r) for r in v)),'|',dict(collections.Counter(r['tag'] or r['shape'] for r in v).most_common(12)))
        for r in [q for b in ('THIN MARGIN','REACH') for q in [x for x in v if band(x)==b][:int(sys.argv[1]) if len(sys.argv)>1 else 12]]: print('   ',band(r),('FOE '+str(foe(r))) if foe(r) else '',r['wall'],r['tag'],'top',r['top'],'over it',r['highestTag'],r['highest'],'sheds' if r['highestSheds'] else 'holds','| from',r['stand'],'on',r['on'],'| up',r['upTop'],'dist',r['dist'],r['foot'],'' if r['sight'] else 'NO SIGHT','| thick',r['thick'],'| by',r['by'][:1])
