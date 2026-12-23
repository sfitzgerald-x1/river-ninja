import json,sys
for s in sys.argv[1:]:
    d=json.load(open(f'/Users/scott/workspace/river-ninja-arena-audit-out/hole/out13/palace-s{s}.json'))
    print('area',d['out'][0]['dom'])
    for r in d['out']:
        print(f"seed {s} | {r['stage']} | tops {r['tops']} | {'HOLDS' if not r['extra'] else 'REACHES '+str([(e['space'],e['places']) for e in r['extra']])} | places {r['reached']}, at the area's north or south edge {r['edge']} | wanted but not reached {r['missing']} | beside the hall over 74 m: {r['hall']['n']} {r['hall']['top'][:3]} | {r['seconds']} s")
        for e in r['extra'][:3]:
            print('    to',e['space'],'in',len(e['way'])-1,'hops, the last:'); [print('       ',*w) for w in e['way'][-9:]]
