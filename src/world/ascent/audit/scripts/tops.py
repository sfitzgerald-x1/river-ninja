import json,sys
HEAD=sys.argv[1] if len(sys.argv)>1 else ''
def gap(a,b): return round((max(a[0]-b[3],b[0]-a[3],0)**2+max(a[2]-b[5],b[2]-a[5],0)**2)**.5,2)
for s in (1,2):
    try: d=json.load(open(f'/Users/scott/workspace/river-ninja-arena-audit-out/hole/out15/tops-{HEAD}s{s}.json'))
    except FileNotFoundError: print('seed',s,'no level'); continue
    T=d['tops']; print('======== seed',s,'tops',len(T))
    for t in sorted(T,key=lambda t:(t['box'][4],t['box'][2])):
        top=t['box'][4]; over=[u for u in T if u is not t and u['box'][4]>top+.05 and gap(t['box'],u['box'])==0 and u['box'][1]<=top+.05 and u['box'][0]<=t['box'][0]+.05 and u['box'][3]>=t['box'][3]-.05 and u['box'][2]<=t['box'][2]+.05 and u['box'][5]>=t['box'][5]-.05]
        if over: continue # (a wall under its own coping: the coping speaks)
        print(t['id'],t['tag'],t['box'],'SHEDS' if t['sheds'] else 'HOLDS','| water',t['water'])
        print('     next tops within 4 m:',[(u['id'],u['tag'],u['box'][4],'sheds' if u['sheds'] else 'holds','gap',gap(t['box'],u['box']),'up',round(u['box'][4]-top,2)) for u in T if u is not t and gap(t['box'],u['box'])<=4 and u['box'][4]>=top-.05][:6])
        for n in [n for n in t['near'] if n['under']>0.3][:5]: print('     footing under',n['under'],'d',n['d'],n['at'],n['on'],'| ON A TOP' if n['onTop'] else '','| outside' if n['outside'] else '| inside','| ground',n['g'],n['m2'],'m2',n['facts'][:3])
        h=[n for n in t['near'] if n['outside'] and not n['onTop']][:1]
        for n in h: print('     HIGHEST OUTSIDE FOOTING under',n['under'],'d',n['d'],n['at'],n['on'])
    if HEAD: continue
    try:
        for o in json.load(open(f'/Users/scott/workspace/river-ninja-arena-audit-out/hole/out15/west-s{s}.json'))['out']: print('-- search, every gate shut (main ee00e5f3):',o['stage'],'reached',o['reached'],'| tops from 79.5 m, x < -28, z 826 to 940:',o['onTops'],'| highest reached near the low end:',o['near81'][:6],'| west x < -58:',o['westOf'],'| beyond what is his',[(e['space'],e['places']) for e in o['extra']])
    except FileNotFoundError: print('-- no search yet')
