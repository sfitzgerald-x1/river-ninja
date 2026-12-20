import json
def P(x): return f'{{px:{x}}}'
def Z(z): return f'{{pz:{z}}}'
def Sd(v): return f'{{S:{v}}}'
def poly(pts, col, w, dash='', op=1, cap='square'):
    return f'<polyline points="{" ".join(P(x)+","+Z(z) for x,z in pts)}" fill="none" stroke="{col}" stroke-width="{w}" stroke-dasharray="{dash}" opacity="{op}" stroke-linecap="{cap}" stroke-linejoin="round"/>'
def rect(x0,z0,x1,z1,fill,op,stroke='none',sw=1,dash=''):
    return f'<rect x="{P(x0)}" y="{Z(z1)}" width="{Sd(x1-x0)}" height="{Sd(z1-z0)}" fill="{fill}" opacity="{op}" stroke="{stroke}" stroke-width="{sw}" stroke-dasharray="{dash}"/>'
def text(x,z,s,col='#000',fs=10,bold=True,anchor='start'):
    return f'<text x="{P(x)}" y="{Z(z)}" font-size="{fs}" fill="{col}" font-weight="{"bold" if bold else "normal"}" text-anchor="{anchor}" paint-order="stroke" stroke="#fff" stroke-width="3">{s}</text>'
def hatch(x0,z0,x1,z1,col,label=None,lx=None,lz=None):
    out=[rect(x0,z0,x1,z1,col,0.35,col,1,'2 2')]
    if label: out.append(text(lx if lx is not None else x0+1, lz if lz is not None else (z0+z1)/2, label, col, 9))
    return out
def star(x,z,label):
    return [f'<circle cx="{P(x)}" cy="{Z(z)}" r="8" fill="#ffd54f" stroke="#e65100" stroke-width="2"/>', text(x+3,z-4,label,'#e65100',10)]
def post(x,z,label,col='#4a148c'):
    return [f'<circle cx="{P(x)}" cy="{Z(z)}" r="6" fill="none" stroke="{col}" stroke-width="2" stroke-dasharray="2 1"/>', text(x+2.5,z+1.5,label,col,8)]
def barred(x0,x1,z):
    return [poly([(x0,z),(x1,z)],'#000',5), f'<text x="{P((x0+x1)/2)}" y="{Z(z-1.2)}" font-size="13" text-anchor="middle" fill="#d50000" font-weight="bold">✕</text>']
def collapsed(x0,z0,x1,z1,label):
    return [rect(x0,z0,x1,z1,'#9e9e9e',0.9,'#000',0.8), poly([(x0,z0+2),(x0+3,z0+5),(x1-3,z0+3),(x1,z0+6)],'#d50000',2), text(x1+1,z1,label,'#d50000',9)]
def wardlab(x,z,s,col): return text(x,z,s,col,11)

# ---------- VARIANT A: compact (recommended), r2: the terrain coder's accepted ground
A=[]
# terrain (accepted proposal)
A+=hatch(69,740,125,890,'#795548','TERRAIN: the river valley closed with rock (x 69…120 from z 740); the river springs from a fall at (78, 70, 736)',70,800)
A+=hatch(-90,840,-44,890,'#795548','TERRAIN: the summit carried west',-88,865)
A.append(text(-60,886,'TERRAIN: valley carried north to z 1,050; a ridge at z 960–1,000 (150–190 m) hides the edge; side crests x ±125–130','#795548',9))
# forest: option (i) the road itself through the loop
lobe=[(-8,610),(-14,609),(-30,608),(-46,606),(-54,614),(-46,626),(-28,628),(-12,624),(1,617)]
A+=[rect(-60,598,-6,634,'#2e7d32',0.30,'#1b5e20',1.2,'4 2'), text(-78,640,'FOREST (i): the SNOW ROAD itself runs the western loop (+ 86 m; road 221 m to the bridge); F3–F5 on it','#1b5e20',9)]
A.append(poly(lobe,'#c9a66b',6,'',0.95,'round')); A.append(poly(lobe,'#1b5e20',1.2,'3 2'))
A+=[f'<text x="{P(-6)}" y="{Z(612)}" font-size="13" fill="#d50000" font-weight="bold">✕</text>', text(-3,604,'old stretch closed: bamboo palisade, no way over','#d50000',8)]
A+=hatch(-62,606,-44,622,'#6d4c41','',)
A.append(text(-78,596,'bench cut x −60…−44; ditch at x −38 filled (terrain)','#6d4c41',8))
for x,z,l in [(-20,603,'F3'),(-46,600,'F4'),(-36,633,'F5')]: A+=post(x,z,l)
A.append(poly([(-18,578),(-34,574),(-48,584),(-50,600),(-40,614),(-26,618),(-8,610)],'#1b5e20',1.0,'1 3'))
A.append(text(-75,571,'(ii) side loop (dotted): skippable, not recommended','#1b5e20',8,False))
# outer curtain (≈ 115 m): (−48, 716) → the gatehouse → (64, 716) → the new cliff (66, 736)
A.append(poly([(-48,717.5),(24,717.5)],'#b71c1c',7)); A.append(poly([(32,717.5),(64,717.5),(66,736)],'#b71c1c',7))
A.append(text(-46,712,'OUTER CURTAIN ≈ 115 m (top ≥ 80, out of reach): west rim → the gatehouse → the new cliff (66, 736)','#b71c1c',9))
A+=[rect(23,714,33,723,'#5d4037',0.9,'#000',1), text(34,724,'MAIN GATEHOUSE (the sanmon), opening 4 m','#5d4037',9)]
A.append(text(-40,704,'pursuers from the forest hold at this gate line','#880e4f',8))
A+=star(-6,708,'Gate shrine (outside; a rest)')
# ward 1
A+=[rect(-22,719,53,744,'#1565c0',0.13,'#1565c0',1.2,'5 3'), wardlab(42,740,'W1 OUTER WARD (68)','#0d47a1')]
A+=[rect(-8,733,4,742,'#8d6e63',0.95,'#000',0.8), text(-21,729,'barracks; behind it','#3e2723',8,False), text(-21,724,'the POSTERN →','#3e2723',8,False)]
A+=[rect(34,725,40,733,'#8d6e63',0.95,'#000',0.8), text(41,730,'guardhouse (cover)','#3e2723',8,False)]
A.append(poly([(-22,738),(-8,738),(-8,745.5),(53,745.5)],'#4e342e',5)); A.append(text(-21,740,'(jogs round the pagoda)','#4e342e',7,False))
A+=barred(28,32,745.5); A.append(text(33,748,'inner gate 1 BARRED','#d50000',8))
A+=[rect(-3,743.5,1,747.5,'#ffeb3b',1,'#000',1)]
A+=[rect(49,739,53,745,'#9e9e9e',0.95,'#000',0.6), text(44,737,'S1','#000',8)]
A+=[rect(-10,739,-6,745,'#9e9e9e',0.95,'#000',0.6), text(-14,737,'S2','#000',8)]
# ward 2
A+=[rect(-22,748,38,804,'#2e7d32',0.10,'#2e7d32',1.2,'5 3'), wardlab(16,800,'W2 GARDEN WARD (68)','#1b5e20')]
A+=collapsed(-6,798,6,806,'grand stair COLLAPSED')
# ward 3 (the terrain's terrace at 73: x −58…−24, z 770…830)
A+=[rect(-58,770,-24,830,'#ef6c00',0.16,'#ef6c00',1.2,'5 3'), wardlab(-57,766,'W3 WEST TERRACE (73)','#e65100')]
A+=[rect(-52,790,-40,800,'#8d6e63',0.95,'#000',0.8), text(-55,786,'storehouse','#3e2723',8,False)]
A+=[rect(-27,784,-23,800,'#9e9e9e',0.95,'#000',0.8), text(-36,781,'S3 68→73','#000',8)]
A.append(poly([(-24,770),(-24,800)],'#4e342e',4)); A.append(text(-23,775,'rampart 2 (78), ends z 800','#4e342e',8,False))
A+=[rect(-34,808,-23,812,'#9e9e9e',0.95,'#000',0.8), text(-56,814,'S4 73→78 (cut in the wall)','#000',8)]
A+=[rect(-23,809,-21,812,'#ffeb3b',1,'#000',1), text(-56,820,'INNER GATE 2: a gap in the court wall (no lintel)','#5d4037',8)]
A+=[rect(-30,770,-26,778,'#9e9e9e',0.95,'#000',0.6), text(-36,768,'S5','#000',8)]
# ward 4 + upper ward
A+=[rect(-22,806,22,835,'#6a1b9a',0.12,'#6a1b9a',1.2,'5 3'), wardlab(-20,804,'W4 INNER WARD (78)','#4a148c')]
A+=[rect(-22,827,22,833,'#ffd54f',0.45,'#e65100',1,'3 2'), text(-20,830,'the Temple walk shrine\'s 2nd activate zone (both ways cross it)','#e65100',8)]
A+=[rect(22,816,60,860,'#ff6f00',0.10,'#ff6f00',1.2,'5 3'), wardlab(30,858,'UPPER WARD (78): the parkour arrival','#e65100')]
A+=[f'<circle cx="{P(54)}" cy="{Z(819)}" r="{Sd(8)}" fill="none" stroke="#d50000" stroke-width="1" stroke-dasharray="2 2"/>', text(58,812,'8 m round the landing: nobody','#d50000',8)]
A+=star(-44,774,'Mid shrine')
# routes
main=[(-6,708),(28,712),(28,722),(8,730),(-1,742),(-1,750),(-12,760),(-20,780),(-25,792),(-36,800),(-34,810),(-22,810.5),(-10,820),(0,834)]
A.append(poly(main,'#0d47a1',3.2,'',0.95,'round')); A.append(text(-60,742,'MAIN WAY','#0d47a1',9))
park=[(28,722),(50,740),(55,748),(55,766),(55,790),(55,812),(40,820),(26,820),(8,828),(0,834)]
A.append(poly(park,'#ff6f00',3.2,'6 3',0.95,'round')); A.append(text(60,792,'PARKOUR ENTRY: the slot gorge','#e65100',9))
# posts: the enemies coder's garrison (r2: F6 two blades, none within 8 m of the landing; F5 re-placed for the moved gate)
for x,z,l in [(28,724,'F1 H'),(36,736,'F1 B'),(6,739,'F1 B'),(20,728,'F1 B~'),(51,745.5,'F1 A'),(-6,745.5,'F1 A'),
              (-3,771.8,'F3 B'),(-20,788,'F3 B'),(10,760,'F3 P'),(-24,790,'F3 A'),
              (-46,803,'F4 B'),(-36,804,'F4 B'),(-29,806,'F4 B'),
              (-16,811,'F5 H'),(-11,820,'F5 B'),(11,815,'F5 B'),(-21.7,826,'F5 A'),(20,812,'F5 A'),
              (30,821,'F6 B'),(27,811,'F6 B'),(2,656,'U1 B'),(14,666,'U1 B'),(22,676,'U1 B'),(30,697,'L2')]:
    A+=post(x,z,l)
json.dump({'svg':A,'title':'VARIANT A r2 (recommended): the compact fortress on the terrain coder’s accepted ground — a layout study, nothing built','legend':['Dark red: the outer curtain (top out of reach). Brown: inner walls (rampart walks). ✕ barred gate; red zigzag: collapsed stair; yellow square: the postern.','Blue: the MAIN WAY (gate shrine → sanmon → W1 → the postern behind the barracks → W2 → the west stair → W3 → inner gate 2 → W4 → the hall door).','Orange dashed: the PARKOUR ENTRY (W1 → the gorge stair → the wall-run chain → the far deck = the upper ward → the doorway → W4). Dashed purple circles: the enemies coder’s garrison PROPOSAL (F1 gate + W1, F3 garden, F4 terrace, F5 the hall’s court, F6 the parkour arrival, U1 village; H heavy, B blade, A archer, P phantom).','Brown hatch: the terrain coder’s accepted ground. Green: the forest, option (i) (the road runs the loop; the old stretch closed); dotted: option (ii). S1–S5: the five new stairs, all wall to wall.']},open('study/overlay-A.json','w'))

# ---------- VARIANT B: large (the climb inside, the river inside, a second parkour entry)
B=[]
B+=hatch(-75,872,125,890,'#795548','TERRAIN (ask): the valley head closed; the map extended north',-70,881)
B+=hatch(-75,834,-24,872,'#795548','')
B.append(poly([(-40,690),(16,690)],'#b71c1c',7)); B.append(poly([(32,690),(74,690)],'#b71c1c',7)); B.append(poly([(82,690),(122,690),(122,880)],'#b71c1c',7))
B+=[rect(15,686,33,694,'#5d4037',0.9,'#000',1), text(-38,684,'OUTER CURTAIN at z 690 (the climb inside), west rim → east rim','#b71c1c',10)]
B+=[rect(74,687,82,693,'#1565c0',0.9,'#000',1), text(84,686,'WATER GATE (barred: the river passes, no one else)','#0d47a1',9)]
B+=star(6,676,'Gate shrine (outside)')
B+=[rect(14,694,34,718,'#1565c0',0.13,'#1565c0',1.2,'5 3'), wardlab(36,700,'W0 BARBICAN: the climb + landing','#0d47a1')]
B+=[rect(-22,719,53,744,'#1565c0',0.13,'#1565c0',1.2,'5 3'), wardlab(36,736,'W1 OUTER WARD','#0d47a1')]
B+=[rect(-22,748,38,804,'#2e7d32',0.10,'#2e7d32',1.2,'5 3'), wardlab(16,800,'W2 GARDEN WARD','#1b5e20')]
B+=[rect(-56,760,-24,834,'#ef6c00',0.16,'#ef6c00',1.2,'5 3'), wardlab(-55,756,'W3 WEST TERRACE','#e65100')]
B+=[rect(-22,806,22,835,'#6a1b9a',0.12,'#6a1b9a',1.2,'5 3'), wardlab(-20,810,'W4 INNER WARD','#4a148c')]
B+=[rect(64,700,120,870,'#0277bd',0.08,'#0277bd',1.2,'5 3'), wardlab(70,850,'EAST WARD: the river court (closed to the route)','#01579b')]
B.append(poly([(64,700),(64,870)],'#4e342e',5)); B.append(text(66,820,'inner east wall','#4e342e',8,False))
B+=collapsed(-6,798,6,806,'grand stair COLLAPSED')
B.append(poly([(-22,738),(-8,738),(-8,745.5),(53,745.5)],'#4e342e',5))
B+=barred(28,32,745.5)
B.append(poly([(-24,770),(-24,782)],'#ff6f00',6)); B.append(text(-21,776,'2nd PARKOUR ENTRY: a kick pair up the west terrace wall','#e65100',9))
park=[(28,722),(50,740),(55,748),(55,766),(55,790),(55,812),(40,820),(26,820),(8,828),(0,834)]
B.append(poly(park,'#ff6f00',3.2,'6 3',0.95,'round'))
main=[(6,676),(24,688),(24,700),(26,716),(8,730),(-1,742),(-1,750),(-12,760),(-20,780),(-25,792),(-36,800),(-29,812),(-23,823),(-10,826),(0,834)]
B.append(poly(main,'#0d47a1',3.2,'',0.95,'round'))
B+=star(-44,764,'Mid shrine')
json.dump({'svg':B,'title':'VARIANT B (larger): the curtain at the climb\'s foot, the river inside behind a water gate, two parkour entries','legend':['Same key as Variant A. B walls the whole valley width (≈ 165 m of curtain, a water gate over the river) instead of asking the terrain to end the river valley; the climb becomes a barbican (W0);','the east river valley becomes a closed "east ward"; a second parkour entry climbs the west terrace wall from the garden by a kick pair. More solids, a longer fight, more to measure.']},open('study/overlay-B.json','w'))
