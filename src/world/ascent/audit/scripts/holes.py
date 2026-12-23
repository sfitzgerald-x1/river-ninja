import json
d=json.load(open('/Users/scott/workspace/river-ninja-arena-audit-out/hole/out15/holes-s1.json')); print('done',d['done'],'commit',d['commit'],'windows',len(d['windows']))
import collections; print(collections.Counter(r['verdict'] for r in d['windows']))
d['windows']=[r for r in d['windows'] if 'corner' in r['name'] and (r['verdict']!='closed' or 'moved' in r['name'] or r['name'].startswith(("fort 2","fort 3")))]
for r in d['windows']:
    print(r['name'],'|',r['state'],'|',r['verdict'].upper(),'| box',r['box'],'band',r['band'],'| crest: wall',r['walled'],'lowest',r['lowestTop'],'highest',r['highestTop'],'| free columns start',r['startColumns'],'goal',r['goalColumns'],'| widest',r['widest'])
    for k,w in r['ways'].items(): print('   ',k,'crosses at',w['crossing'],'| path',w['path'][::4])
    if r['onFoot']: print('    on foot',r['onFoot'][::5])
for c in d['controls']: print('control','OK ' if c['ok'] else 'FAILED',c['name'],'| expected',c['expected'],'| got',c['got'])
