#!/usr/bin/env python3
"""Build foods.json from USDA FoodData Central CSV downloads (public domain).

  build-foods.py OUT.json FNDDS_DIR SR_LEGACY_DIR

Each directory is an unzipped CSV download from https://fdc.nal.usda.gov/download-datasets
Output: {"foods": [[name, [kcal,protein,carbs,fat,fiber,sugar,sodium mg,alcohol g] per 100 g, [[portion, grams]...]], ...]}
"""
import csv, json, re, sys, os, collections
NUT = {1008: 0, 208: 0, 1003: 1, 203: 1, 1005: 2, 205: 2, 1004: 3, 204: 3, 1079: 4, 291: 4, 2000: 5, 269: 5, 1093: 6, 307: 6, 1018: 7, 221: 7}
SKIP = re.compile(r'\b(baby ?food|infant|babyfood|human milk|as ingredient|USDA commodity|for use on a sandwich)\b', re.I)
# NFS / NS as to ... are USDA shorthand for 'not further specified'
clean = lambda n: re.sub(r'\s+', ' ', re.sub(r',? \(?(NFS|NS as to [^,)]*)\)?', '', n)).strip(' ,')
rows = lambda d, f: csv.DictReader(open(os.path.join(d, f), encoding='utf-8-sig', newline=''))
num = lambda x: int(x) if x == int(x) else x
seen, out = set(), []
for d in sys.argv[2:]:
    units = {r['id']: r['name'] for r in rows(d, 'measure_unit.csv')} if os.path.exists(os.path.join(d, 'measure_unit.csv')) else {}
    vals, ports = collections.defaultdict(lambda: [None] * 8), collections.defaultdict(list)
    for r in rows(d, 'food_nutrient.csv'):
        i = NUT.get(int(r['nutrient_id']))
        if i is not None and r['amount']: vals[r['fdc_id']][i] = float(r['amount'])
    for r in rows(d, 'food_portion.csv'):
        g = float(r['gram_weight'] or 0)
        if g <= 0: continue
        t = (r.get('portion_description') or '').strip()
        if not t:
            a = float(r['amount'] or 1); u = units.get(r['measure_unit_id'], '')
            t = ' '.join(x for x in ('%g' % a, '' if u in ('undetermined', '') else u, r['modifier'].strip()) if x)
        if re.search(r'guideline', t, re.I): continue   # a splash or topping amount, not a serving
        if re.search(r'not specified', t, re.I): t = '1 typical serving'
        ports[r['fdc_id']].append((int(r['seq_num'] or 99), t[:60], g))
    for r in rows(d, 'food.csv'):
        n, v = clean(r['description']), vals.get(r['fdc_id'])
        k = ' '.join(sorted(re.findall(r'[a-z0-9%]+', n.lower())))
        if not v or v[0] is None or SKIP.search(n) or k in seen: continue
        seen.add(k)
        ps, had = [], set()
        for _, t, g in sorted(ports.get(r['fdc_id'], [])):
            if t not in had: had.add(t); ps.append([t, num(round(g, 1))])
        ps.sort(key=lambda p: p[0] != '1 typical serving')
        if ps and ps[0][0] == '1 typical serving':   # prefer a real name ("1 egg") when it weighs the same
            same = [p for p in ps[1:] if p[1] == ps[0][1]]
            if same: ps.remove(same[0]); ps[0] = same[0]
        out.append([n, [num(round(x or 0, 0 if i in (0, 6) else 1)) for i, x in enumerate(v)], ps[:7] or [['100 g', 100]]])
json.dump({'source': 'USDA FoodData Central (FNDDS and SR Legacy), public domain', 'foods': out}, open(sys.argv[1], 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(out), 'foods')
