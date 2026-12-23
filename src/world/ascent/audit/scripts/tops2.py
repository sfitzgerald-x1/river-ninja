import json
def gap(a,b): return round((max(a[0]-b[3],b[0]-a[3],0)**2+max(a[2]-b[5],b[2]-a[5],0)**2)**.5,2)
def load(h,s):
    d=json.load(open(f'/Users/scott/workspace/river-ninja-arena-audit-out/hole/out15/tops-{h}s{s}.json')); T=d['tops']; out=[]
    for t in T:
        b=t['box']; cov=[u for u in T if u is not t and u['box'][4]>b[4]+.05 and u['box'][1]<=b[4]+.05 and u['box'][0]<=b[0]+.05 and u['box'][3]>=b[3]-.05 and u['box'][2]<=b[2]+.05 and u['box'][5]>=b[5]-.05]
        if not cov: out.append(t)
    return out,d
for h,label in (('','main ee00e5f3'),('gate2-','raised b76c9b4a')):
    R={s:load(h,s) for s in (1,2)}
    k=lambda t:(tuple(t['box'][i] for i in (0,2,3,5,4)),t['sheds'])
    A,B=[{k(t) for t in R[s][0]} for s in (1,2)]; print('=====',label,'| tops',len(A),len(B),'| only on one seed',sorted(A^B)[:6])
    foot=lambda s:{k(t):min([n['under'] for n in t['near'] if not n['onTop'] and n['under']>.3] or [99]) for t in R[s][0]}
    F1,F2=foot(1),foot(2); print('   footings that differ between the seeds:',[(q[0],F1[q],F2[q]) for q in F1 if q in F2 and abs(F1[q]-F2[q])>.05][:8])
    for t in sorted(R[1][0],key=lambda t:(t['box'][2],t['box'][0])):
        b=t['box']
        if b[2]>872 or b[4]<79: continue
        f=[n for n in t['near'] if not n['onTop'] and n['under']>.3]; m=f[0] if f else None; on=[n for n in t['near'] if n['onTop'] and n['d']<1 and abs(n['under'])<.05]
        nb=[u for u in R[1][0] if u is not t and gap(b,u['box'])<=.6]
        print(f"  {t['tag']:12s} x {b[0]}..{b[3]} z {b[2]}..{b[5]} top {b[4]} {'sheds' if t['sheds'] else 'HOLDS'} | footing {m['under'] if m else 'none in 14 m'} {m['at'] if m else ''} {m['on'] if m else ''} | beside it: {[(u['tag'],u['box'][4],'sheds' if u['sheds'] else 'HOLDS',round(u['box'][4]-b[4],2)) for u in nb]}")
for s in (1,2):
    o=json.load(open(f'/Users/scott/workspace/river-ninja-arena-audit-out/hole/out15/west-s{s}.json'))['out'][0]; print('search seed',s,o['stage'],'shut',o['shut'],'reached',o['reached'],'tops',o['onTops'],'near the low end',o['near81'][:3],'west',o['westOf'],'extra',o['extra'])
    d=load('',s)[1]; print('  west side by grounds',[(w['hi'],w['highestAt'],w['m2'],w['facts'][:2]) for w in d['west']][:6])
