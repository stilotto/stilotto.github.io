#!/usr/bin/env python3
"""Build brands.json (packaged foods from well-known US brands) from the USDA Branded Foods CSV download (public domain).

  build-brands.py OUT.json DIR

DIR holds food.csv and branded_food.csv from https://fdc.nal.usda.gov/download-datasets, and nut.csv, a cut of food_nutrient.csv:
  awk -F'","' '$3 ~ /^(1008|1003|1004|1005|1079|2000|1063|1093|1018)$/ {print $2","$3","$4}' food_nutrient.csv > nut.csv
Output: {"foods": [[name, [kcal,protein,carbs,fat,fiber,sugar,sodium mg,alcohol g] per 100 g or ml, [[serving, grams]], 1 if measured in ml], ...]}
"""
import collections, csv, json, re, sys
out, d = sys.argv[1], sys.argv[2]
PER_STORE, PER_BRAND = 260, 700
STORE = re.compile(r"great value|market|good & gather|favorite day|365|whole foods|member'?s|simpl[ey] (truth|balanced)|kirkland|goya|russell stover", re.I)
# makers whose whole range is wanted
OWNER = re.compile(r"kellogg|kellanova|wk kellogg|general mills|frito|mondelez|nabisco|kraft|heinz|campbell|pepperidge|conagra|quaker|pepsi|coca.?cola|keurig|dr pepper|nestle|hershey|mars |mars,|wrigley|ferrero|post (consumer|foods|holdings)|danone|dannon|chobani|yoplait|unilever|hormel|tyson|smucker|hostess|mccormick|barilla|kind,? llc|clif bar|snyder|utz|b&g foods|bimbo|flowers foods|sargento|blue diamond|ocean spray|del monte|dole |bush brothers|goya|amy's|annie's|stonyfield|tillamook|trader joe|kirkland|costco|quest nutrition|simply good|atkins|rxbar|red bull|monster (energy|bev)|la ?croix|national beverage|spindrift|celsius|oatly|califia|beyond meat|impossible foods|lactalis|bel brands|land o.?lakes|johnsonville|jennie|butterball|perdue|applegate|foster farms|rao'?s|sovos|premier nutrition|fairlife|mccain|ore.?ida|j&j snack|little debbie|mckee|ben & jerry|dreyer|talenti|halo top|wells (enterprises|dairy)|siggi|noosa|skinny ?pop|amplify|pirate|popchips|siete|simple mills|mary's gone|wasa|king's hawaiian|dave's killer|thomas|arnold|martin's famous|mission foods|old el paso|cabot|vital farms|eggland|bumble bee|starkist|gorton|van de kamp|green giant|birds eye|pinnacle|welch|mott|tropicana|simply orange|minute maid|nature.?s own|bob's red mill|justin's|planters|wonderful|sun.?maid|sabra|hope foods|bolthouse|naked juice|suja|lifeway|muscle milk|cytosport|optimum|orgain|vega|huel|soylent|slimfast|ensure|abbott|glucerna|boost", re.I)
BRAND = re.compile(r"^(great value|marketside|good ?& ?gather|favorite day|market pantry|365( .*)?|whole foods market|trader joe'?s|kirkland( signature)?|member'?s mark|simple truth( organic)?|clancy'?s|millville|benton'?s|specially selected|simply nature|friendly farms|season'?s choice|mama cozzi.*|lean cuisine|stouffer.*|digiorno|tombstone|red baron|totino.*|hot pockets|healthy choice|marie callender'?s|banquet|devour|el monterey|evol|smart ones|boar'?s head|dietz.*|hillshire.*|jimmy dean|bob evans|oscar mayer|ball park|nathan'?s.*|hebrew national|sara lee|entenmann'?s|tastykake|krispy kreme|dunkin.*|starbucks|panera.*|p\.?f\.? chang'?s|chick-?fil-?a|taco bell|lipton|arizona|snapple|pure leaf|gold peak|brisk|bai|vitaminwater|bodyarmor|gatorade|powerade|propel|poppi|olipop|zevia|bubly|polar|perrier|san pellegrino|liquid i\.?v\.?|kikkoman|tabasco|frank'?s.*|hidden valley|ken'?s.*|newman'?s own|wish-?bone|marzetti|primal kitchen|hellmann'?s|duke'?s|best foods|prego|ragu|bertolli|classico|progresso|swanson|pacific.*|lundberg.*|near east|rice-?a-?roni|zatarain'?s|knorr|uncle ben'?s|ben'?s original|velveeta|babybel|laughing cow|philadelphia|horizon organic|organic valley|silk|so delicious.*|almond breeze|coffee-?mate|international delight|chobani|fage|oikos|two good|activia|breyers|haagen-?dazs|klondike|drumstick|good humor|popsicle|outshine|yasso|blue bunny|friendly'?s|turkey hill|ghirardelli|lindt|godiva|dove|russell stover|haribo|sour patch.*|skittles|starburst|jolly rancher|jelly belly|nerds|trolli|werther'?s.*|tootsie.*|swedish fish|lenny ?& ?larry'?s|larabar|luna|pure protein|perfect bar|barebells|one|built.*|think!?|nature'?s bakery|made ?good|goodles|banza|ithaca|cape cod|kettle.*|herr'?s|wise|snack factory|terra|stacy'?s|triscuit|wheat thins|ritz|premium|club|town house|cheez-?it|goldfish|carr'?s|tate'?s.*|chips ahoy!?|oreo|nutter butter|voortman.*|famous amos|mrs\.? fields|duncan hines|betty crocker|pillsbury|krusteaz|bisquick|eggo|kodiak.*|van'?s|nutella|jif|skippy|smucker'?s|peter pan|bonne maman|polaner|jack link'?s|slim jim|chomps|epic|country archer|morningstar.*|gardein|boca|tofurky|nasoya|sweet earth|wonder|pepperidge farm|oroweat|franz|sunbeam|rold gold|snyder'?s.*|emerald|fisher|kar'?s|sahale.*|crunchmaster|glutino|schar|udi'?s|enjoy life|back to nature|kashi|cascadian farm|nature'?s path|barbara'?s|cheerios|malt.?o.?meal|cream of wheat|jell-?o|snack pack|swiss miss|nesquik|ovaltine|carnation.*|country time|crystal light|kool-?aid|capri sun|v8|juicy juice|simply( .*)?|evolution fresh|truly|white claw)$", re.I)
SMALL = {'and', 'with', 'of', 'in', 'the', 'a', 'for', 'to', 'or', '&'}
clean = lambda s: re.sub(r'\s+', ' ', re.sub(r'[®™©\u200b]', '', s).replace('’', "'")).strip(' ,-.')
key = lambda s: ' '.join(sorted(set(re.findall(r'[a-z0-9%]+', s.lower().replace("'", '')))))
def title(s):
    return ' '.join(w.lower() if i and w.lower() in SMALL else w if re.search(r'\d', w) else w[:1].upper() + w[1:].lower() for i, w in enumerate(s.split()))

pick = {}
for r in csv.DictReader(open(f'{d}/branded_food.csv', encoding='utf-8-sig', newline='')):
    if r['discontinued_date'] or r['market_country'] not in ('United States', ''): continue
    brand = clean(r['brand_name'] or ''); owner = clean(r['brand_owner'])
    if not (OWNER.search(owner) or OWNER.search(brand) or BRAND.match(brand)): continue
    if re.search(r'baby|infant|toddler|pet food|supplement|vitamin|herbal|alcohol(?!ic)', r['branded_food_category'], re.I): continue
    unit = r['serving_size_unit'].lower(); size = float(r['serving_size'] or 0)
    if unit not in ('g', 'grm', 'ml', 'mlt') or not 1 <= size <= 750: continue
    g = r['gtin_upc'].lstrip('0'); f = r['fdc_id']
    if g not in pick or int(pick[g][0]) < int(f): pick[g] = (f, brand, owner, clean(r['household_serving_fulltext']), size, unit[0] == 'm')
want = {v[0] for v in pick.values()}; print(len(want), 'products from these brands')
names = {r['fdc_id']: r['description'] for r in csv.DictReader(open(f'{d}/food.csv', encoding='utf-8-sig', newline='')) if r['fdc_id'] in want}
IDX = {'1008': 0, '1003': 1, '1005': 2, '1004': 3, '1079': 4, '2000': 5, '1063': 5, '1093': 6, '1018': 7}
nut = collections.defaultdict(lambda: [None] * 8)
for line in open(f'{d}/nut.csv'):
    f, n, a = line.rstrip('\n').split(',')[:3]
    if f in want and a: nut[f][IDX[n]] = float(a)

SIZE = re.compile(r"[ ,(/-]*\b\d*\.?\d+(?:\s*[x/]\s*\d*\.?\d+)?\s*-?(fl\.? ?oz|oz|ounces?|ct|count|pk|pack|g|gr|kg|lbs?|ml|l|liters?|z|ea|pc|pieces?|cans?|bottles?|gal|qt|pt)\b\.?.*$", re.I)
found = {}; drop = collections.Counter()
for f, brand, owner, serve, size, ml in pick.values():
    v = nut.get(f); n = clean(names.get(f, ''))
    if not v or v[0] is None or not n or None in v[1:4]: drop['no numbers'] += 1; continue
    est = 4 * v[1] + 4 * v[2] + 9 * v[3] + 7 * (v[7] or 0)
    polyol = est - v[0] if est > v[0] else 0                     # fiber and sugar alcohols read lower than 4 kcal per gram
    if v[0] > 910 or (v[0] - est > 25 + .15 * est) or polyol > 25 + .15 * est + 3.5 * v[2] * .5 or v[1] + v[2] + v[3] > 105: drop['numbers disagree'] += 1; continue
    n = SIZE.sub('', n) if len(SIZE.sub('', n)) > 5 else n
    n = clean(re.sub(r'\b(family|large|mega|giant|value|party|king|share|sharing|fun|snack|club|economy) (size|pack)d?\b|\bdisplay ready( pack)?\b|\b(variety|multi) ?pack\b', '', n, flags=re.I)) or n
    parts = []                                                    # "SOUR CREAM CHIPS, SOUR CREAM" repeats itself
    for p in (clean(x) for x in n.split(',')):
        have = set(re.findall(r'\w+', ' '.join(parts).lower()))
        if p and not set(re.findall(r'\w+', p.lower())) <= have: parts.append(p)
    n = ', '.join(parts)
    if n.isupper() or n.islower(): n = title(n)
    b = brand or owner
    b = re.sub(r",? ?(inc|llc|co|company|corp|corporation|us|usa|l\.?p|ltd|sales)\b\.?", '', b, flags=re.I).strip(' ,.')
    if b.isupper() or b.islower(): b = title(b)
    flat = lambda s: re.sub(r"[^a-z0-9]", '', s.lower())
    if b and b.lower() not in ('n/a', 'not a branded item') and flat(b) not in flat(n) and flat(b.split()[0]) not in flat(n): n = f'{b} {n}'
    if not 5 <= len(n) <= 90: drop['name'] += 1; continue
    lab = serve.lower() if re.search(r'\d', serve) and re.search(r'[a-z]', serve, re.I) and 'serving' not in serve.lower() else '1 serving'
    lab = re.sub(r'\s*\([^)]*\)?', '', re.sub(r'\|.*', '', lab)).strip()[:32] or '1 serving'
    if re.fullmatch(r'[\d.]+ ?(g|grm|ml|mlt|gm|grams?)', lab): lab = '1 serving'
    lab = re.sub(r'\boza?\b|\bonz\b', 'oz', lab); lab = re.sub(r'\bfl oz a\b', 'fl oz', re.sub(r'^(\d+)\.0+\b', r'\1', lab))
    if ml: lab += f', {size:g} ml'
    k = key(n)
    if k in found and int(found[k][0]) > int(f): continue
    found[k] = (f, b.upper(), [n, [int(round(x or 0)) if i in (0, 6) else round(x or 0, 1) for i, x in enumerate(v)], [[lab, round(size, 2)]], ml])
by = collections.defaultdict(list)
for x in sorted(found.values(), key=lambda x: -int(x[0])): by[x[1]].append(x[2])
num = lambda x: int(x) if x == int(x) else x
foods = [[n, [num(q) for q in v], [[p[0][0], num(p[0][1])]]] + ([1] if ml else []) for b, L in by.items() for n, v, p, ml in L[:PER_STORE if STORE.search(b) else PER_BRAND]]
json.dump({'source': 'USDA FoodData Central Branded Foods, October 2026, public domain', 'foods': foods}, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(foods), 'kept;', dict(drop)); print([(b, len(L)) for b, L in sorted(by.items(), key=lambda x: -len(x[1]))[:25]])
