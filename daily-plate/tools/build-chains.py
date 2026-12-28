#!/usr/bin/env python3
"""Build chains.json (Starbucks and Dunkin' US menus) for Daily Plate.

  build-chains.py OUT.json STARBUCKS_DIR DUNKIN.json

STARBUCKS_DIR: one JSON per product, saved from https://www.starbucks.com/apiproxy/v1/ordering/<number>/<form>
  (numbers and forms are the "uri" fields in https://www.starbucks.com/apiproxy/v1/ordering/menu)
DUNKIN.json: src/data/nutritionData.json from github.com/ryanzola/dunkin-calculator, which parses Dunkin's nutrition PDF
Output: {"foods": [[name, default size index, [[size, [kcal,protein,carbs,fat,fiber,sugar,sodium mg]], ...]], ...]}
"""
import glob, json, re, sys
out = []
tidy = lambda s: re.sub(r'\s+', ' ', re.sub(r'[®™\u200b]|\(R\)', '', s).replace('’', "'")).strip()

n = 0
for fn in sorted(glob.glob(sys.argv[2] + '/*.json')):
    p = json.load(open(fn))['products'][0]; name = tidy(p['name'])
    if re.search(r'traveler|shopping bag|\btray\b', name, re.I): continue
    sizes = []
    for s in p['sizes']:
        nu = s.get('nutrition') or {}; cal = (nu.get('calories') or {}).get('displayValue')
        if cal is None: continue
        f = {}
        for a in nu.get('additionalFacts') or []:
            f[a['id']] = a.get('value') or 0
            for b in a.get('subfacts') or []: f[b['id']] = b.get('value') or 0
        amt = str((nu.get('servingSize') or {}).get('displayValue') or '').strip(); lab = s['name'].replace('1 Serving', '1 serving').replace('1 Piece', '1 piece')
        amt = re.sub(r'^\d+ ct$', '', amt)
        if amt and amt != lab: lab += f' ({amt})'
        sizes.append([lab, [cal] + [f.get(k, 0) for k in ('protein', 'totalCarbs', 'totalFat', 'dietaryFiber', 'sugars', 'sodium')]])
    if sizes:
        d = next((i for i, x in enumerate(sizes) if x[0].startswith('Grande')), 0)
        out.append([name if name.startswith('Starbucks') else 'Starbucks ' + name, d, sizes]); n += 1

group = {}
def add(name, vec):
    # tidy PDF leftovers: spreadsheet cell codes, doubled size words, stray spaces
    name = re.sub(r'\+H\d+', '', tidy(name)).replace('Extra Large XLarge', 'Extra Large').replace('Reresher', 'Refresher').replace('Wake- Up', 'Wake-Up').replace('Wake Up', 'Wake-Up').replace(' with Black', ', black')
    name = tidy(name); m = re.search(r'(?: -)? (Extra Large|XLarge|Large|Medium|Small)$', name); lab = '1 item'
    if m: lab, name = m[1].replace('XLarge', 'Extra Large'), name[:m.start()]
    else:
        m = re.search(r'(?<!\$) (\d+ (?:Small )?[A-ZÉ][\w ]+)$', name)
        if m: lab, name = m[1].lower(), name[:m.start()]
    name = re.sub(r"\s*\bDunkin' (?!Double|Go)", ' ', ' ' + name).strip().replace('Breakast', 'Breakfast')
    group.setdefault("Dunkin' " + name, {}).setdefault(lab, vec)
for c in json.load(open(sys.argv[3]))['categories']:
    for i in c['items']:
        vec = [i[k] for k in ('calories', 'protein', 'totalCarbs', 'totalFat', 'dietaryFiber', 'totalSugars', 'sodium')]
        # the PDF parser sometimes ran rows together: "<name> 1 Sandwich <15 numbers> <next name>"
        rest = i['name']
        while m := re.match(r'(.+?(?: 1 \w+| - Large Large)) ((?:[\d.,]+ ){15})(\D.+)$', rest):
            q = [float(x.replace(',', '')) for x in m[2].split()]
            add(m[1].replace('Large Large', 'Large'), [q[0], q[10], q[6], q[1], q[7], q[8], q[5]]); rest = m[3]
        add(rest, vec)
ORDER = ['Small', 'Medium', 'Large', 'Extra Large']
for name, s in group.items():
    L = sorted(s.items(), key=lambda x: ORDER.index(x[0]) if x[0] in ORDER else 9)
    out.append([name, next((i for i, x in enumerate(L) if x[0] == 'Medium'), 0), [list(x) for x in L]])
num = lambda x: int(x) if x == int(x) else x
for f in out:
    for s in f[2]: s[1] = [num(x) for x in s[1]]
json.dump({'source': "starbucks.com US menu, December 2026; Dunkin' US nutrition guide, March 4 2026", 'foods': out}, open(sys.argv[1], 'w'), separators=(',', ':'), ensure_ascii=False)
print(n, 'Starbucks,', len(out) - n, "Dunkin'")
