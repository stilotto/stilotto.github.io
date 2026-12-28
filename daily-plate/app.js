'use strict';
/* Daily Plate. No build step. All data lives in localStorage on this device.
   Food record f = {n:name, v:[kcal,protein,carbs,fat,fiber,sugar,sodium mg,alcohol g] per 100 g,
   p:[[portion label, grams, own nutrition?]], d:usual portion index, u:1 when "grams" is only a stand-in for one serving, id: own food}.
   Logged item = {id, s:slot, f, pi:portion index, q:quantity}. */
const KEY = 'daily-plate.v1', SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Drinks'];
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmt = n => Math.round(n).toLocaleString('en-US');
const r1 = n => +(+n).toFixed(1);
const num = v => { const n = parseFloat(v); return isFinite(n) && n >= 0 ? n : 0; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = { x: svg('M6 6l12 12M18 6L6 18'), back: svg('M15 5l-7 7 7 7'), plus: svg('M12 5v14M5 12h14'), prev: svg('M15 5l-7 7 7 7'), next: svg('M9 5l7 7-7 7') };

/* ---------- dates ---------- */
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const shift = (k, n) => { const d = toDate(k); d.setDate(d.getDate() + n); return key(d); };
const today = () => key(new Date());
const monday = k => shift(k, -((toDate(k).getDay() + 6) % 7));
const weekOf = k => { const m = monday(k); return [0, 1, 2, 3, 4, 5, 6].map(i => shift(m, i)); };
const say = (k, o = { weekday: 'short', month: 'short', day: 'numeric' }) => toDate(k).toLocaleDateString('en-US', o);
const dayName = k => k === today() ? 'Today' : k === shift(today(), -1) ? 'Yesterday' : say(k);

/* ---------- state ---------- */
const blank = () => ({ profile: { name: '', unit: 'lb' }, goals: { kcal: 2000, protein: 75, fiber: 25, ex: 150, drinks: 7, weight: 0 }, exBack: true, days: {}, weights: {}, lib: [], meals: [], seen: '', ready: false });
let S = blank();
try { const raw = localStorage.getItem(KEY); if (raw) S = merge(JSON.parse(raw)); } catch (e) { console.error(e); }
function merge(o) { const b = blank(); return { ...b, ...o, profile: { ...b.profile, ...o.profile }, goals: { ...b.goals, ...o.goals } }; }
function save() {
  revoke(cur);
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Could not save: this browser’s storage is full or blocked.'); }
}
let tab = 'today', cur = today(), lastDay = today(), DB = [], dbState = 'loading', brands = 0;
const peek = k => S.days[k] || { food: [], ex: [], won: {} };
const day = k => S.days[k] || (S.days[k] = { food: [], ex: [], won: {} });

/* ---------- maths ---------- */
/* "4 crackers" also offers "1 cracker"; it goes last so saved portion numbers keep their meaning. */
const single = f => { const m = f.p[0][0].match(/^(\d+) ([a-z]+)s$/); if (!m || m[1] < 2 || f.p[0][2] || /^(cup|tbsp|tablespoon|tsp|teaspoon|ounce|oz|gram|serving)$/.test(m[2])) return []; const p = ['1 ' + m[2].replace(/^(?!cook|brown|smooth|pie)(.*)ie$/, '$1y'), f.p[0][1] / m[1]]; p.each = 1; return [p]; };
const portions = f => f.u ? f.p : [...f.p, ['gram', 1], ['ounce', 28.35], ...single(f)];
const grams = it => (portions(it.f)[it.pi] || portions(it.f)[0])[1] * it.q;
/* Coffee-shop sizes carry their own numbers, since a Venti isn't just a bigger Tall. */
const nut = it => { const p = portions(it.f)[it.pi] || portions(it.f)[0], g = p[1] * it.q / 100; return (p[2] || it.f.v).map(x => x * g); };
const one = f => ({ f, pi: f.d || 0, q: 1 });
const sum = items => items.reduce((a, it) => { nut(it).forEach((x, i) => a[i] += x); return a; }, [0, 0, 0, 0, 0, 0, 0, 0]);
const qtyText = it => { const l = (portions(it.f)[it.pi] || portions(it.f)[0])[0]; return it.q === 1 && (it.f.u || /^\d/.test(l)) ? l : `${r1(it.q)} × ${l.replace(/^1 /, '')}`; };
function stat(k) {
  const d = peek(k), n = sum(d.food), burn = d.ex.reduce((a, e) => a + e.k, 0), mins = d.ex.reduce((a, e) => a + e.m, 0);
  const goal = (k === today() ? 0 : d.g) || S.goals.kcal, budget = goal + (S.exBack ? burn : 0);
  return { n, burn, mins, goal, budget, left: budget - n[0], drinks: n[7] / 14, any: d.food.length > 0 };
}
const enough = st => st.n[0] >= Math.max(800, st.goal * .5);
const kcalMet = st => st.any && st.left >= 0 && enough(st);
const weekStat = k => weekOf(k).map(stat).reduce((a, s) => ({ mins: a.mins + s.mins, drinks: a.drinks + s.drinks, any: a.any || s.any || s.mins > 0 }), { mins: 0, drinks: 0, any: false });
const wKeys = () => Object.keys(S.weights).sort();
const KG = 2.20462;                                  // weights are stored in lb
const showW = lb => r1(S.profile.unit === 'kg' ? lb / KG : lb);
const readW = v => S.profile.unit === 'kg' ? num(v) * KG : num(v);
const lastW = () => { const k = wKeys(); return k.length ? S.weights[k[k.length - 1]] : 0; };
const nowSlot = () => { const h = new Date().getHours() + new Date().getMinutes() / 60; return h < 4 ? 3 : h < 10.5 ? 0 : h < 15 ? 1 : h < 17 ? 3 : h < 21 ? 2 : 3; };

/* ---------- food search ---------- */
const stem = w => /^(cook|brown|smooth|vegg|hoag)ies$/.test(w) ? w.slice(0, -1) : w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 4 && /(ch|sh|x|ss|to)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
const words = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/\b(oat|almond|coconut|soy|cashew|rice)milk/g, '$1 milk').replace(/\b(non|low)[- ]fat\b/g, '$1fat').split(/[^a-z0-9%]+/).filter(Boolean).map(stem);
const WID = new Map(), WORDS = [], VOCAB = [];        // every word used in food names gets a number; VOCAB counts the library foods using it
const wid = w => { let i = WID.get(w); if (i === undefined) { WID.set(w, i = WORDS.length); WORDS.push(w); VOCAB.push(0); } return i; };
const uses = w => VOCAB[WID.get(w)] || 0;
const index = (f, own) => ({ f, own, w: words(f.n).map(wid), heads: f.n.split(',').slice(0, 2).map(x => words(x).join(' ')) });
const ODD = /unheated|unprepared|frozen mixture|dried|powder|dehydrated|creamed|mechanically|uncooked|dry mix/i;
const get = u => fetch(u).then(r => { if (!r.ok) throw r.status; return r.json(); });
Promise.all([get('foods.json'), get('chains.json').catch(() => ({ foods: [] }))]).then(([j, c]) => {
  const count = e => { for (const w of new Set(e.w)) VOCAB[w]++; return e; };
  DB = j.foods.map(([n, v, p]) => count(index({ n, v, p })));
  repair();
  for (const [n, d, sizes] of c.foods) { const p = sizes.map(([l, v]) => [l, 100, [...v, 0]]), e = index({ n, v: p[d][2], p, u: 1, d }); e.chain = 1; DB.push(count(e)); } dbState = 'ok'; document.dispatchEvent(new Event('foods'));
  /* 60,000 grocery brands follow, a slice at a time so the app never stalls */
  get('brands.json').then(async b => {
    for (let i = 0; i < b.foods.length; i += 1500) { for (const [n, v, p, ml] of b.foods.slice(i, i + 1500)) { const e = count(index(ml ? { n, v, p, u: 1 } : { n, v, p })); e.chain = e.brand = 1; e.heads = [words(n).join(' ')]; DB.push(e); } await new Promise(r => setTimeout(r)); }
    brands = 1; document.dispatchEvent(new Event('foods'));
  }).catch(() => {});
}).catch(() => { dbState = 'fail'; document.dispatchEvent(new Event('foods')); });
/* ---- search: reads a phrase the way people type it, e.g. "medium iced latte oat milk", "2 eggs", "cup of rice" ---- */
const FILLER = new Set('nf ns raw fresh as to and or with without from the made type all regular plain cooked whole boiled baked grilled fish'.split(' '));
const NOISE = new Set('a an the of with and some my in on from for i had one w plus'.split(' '));
/* A size asked for by one shop's name also finds the other shop's. */
const SIZES = { small: ['small', 'tall'], medium: ['medium', 'grande'], large: ['large', 'venti'], grande: ['grande', 'medium'], venti: ['venti', 'large'], tall: ['tall', 'small'], short: ['short'], trenta: ['trenta', 'extra large', 'large'], xl: ['extra large', 'large'], kid: ['kid', 'small'] };
const UNITS = { cup: 'cup', slice: 'slice', piece: 'piece', tbsp: 'tablespoon', tablespoon: 'tablespoon', tsp: 'teaspoon', teaspoon: 'teaspoon', bowl: 'bowl', can: 'can', bottle: 'bottle', glass: 'glass', serving: 'serving', gram: 'gram', g: 'gram', ounce: 'ounce', oz: 'ounce' };
const COUNT = { half: .5, two: 2, three: 3, four: 4, five: 5, six: 6 };
/* Whole phrases first, then single words that mean the same thing. */
const PHRASES = [[/^(\s*\d*\s*)oreos?\s*$/, '$1oreo chocolate sandwich cookie'], [/\bsbux\b|\bstar ?bucks?\b/g, 'starbucks'], [/\bdunkin\W{0,2}s?\s*do(ugh)?nuts?\b|\bdunkins\b|\bdunkin['’]?(?=\s|$)|\bdunkin donuts\b/g, 'dunkin'], [/\bexpresso\b/g, 'espresso'], [/\bfrapp?e?s?\b/g, 'frappuccino'], [/\boj\b/g, 'orange juice'], [/\bpb ?(&|and|n) ?j\b/g, 'peanut butter jelly sandwich'], [/\bpb\b/g, 'peanut butter'],
  [/\bdiet (coke|pepsi|cola|soda)\b/g, 'soft drink cola diet'], [/^\s*(coke|pepsi|soda|cola)\s*$/g, 'soft drink cola'], [/\bshort ribs?\b/g, 'shortribs'], [/\bmac (&|and|n) cheese\b/g, 'macaroni cheese'], [/\b(extra large|x-?large)\b/g, 'xl'], [/\bfl\.? ?oz\b/g, 'oz'], [/\b(\d+(?:\.\d+)?) ?(g|oz)\b/g, '$1 $2'], [/\bzero sugar\b|\bno sugar\b/g, 'sugar free'], [/\bfat[- ]free\b|\bskimmed\b/g, 'nonfat']];
const SAME = { nonfat: ['skim', 'fat'], skim: ['nonfat'], decaf: ['decaffeinated'], veggie: ['vegetable'], mayo: ['mayonnaise'], bbq: ['barbecue'], coke: ['cola'], soda: ['cola', 'soft'], burger: ['hamburger', 'cheeseburger'], doughnut: ['donut'], donut: ['doughnut'], fry: ['fries', 'french'], fries: ['fry'], parm: ['parmesan'], mozz: ['mozzarella'], choc: ['chocolate'], strawb: ['strawberry'], yoghurt: ['yogurt'], shake: ['milkshake'], zucchini: ['squash'], garbanzo: ['chickpea'], chickpea: ['garbanzo'], cilantro: ['coriander'], sub: ['submarine'], cocoa: ['chocolate'], ice: ['iced'], iced: ['cold'], cold: ['iced'], jam: ['jelly'], jelly: ['jam'], prawn: ['shrimp'], oatmeal: ['oat'] };
function near(a, b, max) {                            // edit distance, counting a swapped pair as one slip
  if (Math.abs(a.length - b.length) > max) return false;
  let p2 = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1);
      low = Math.min(low, c[j]);
    }
    if (low > max) return false; p2 = p; p = c;
  }
  return p[b.length] <= max;
}
function parse(q) {
  q = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); for (const [a, b] of PHRASES) q = q.replace(a, b);
  let qty = 0; const m = q.match(/^\s*(\d*\.?\d+|half|two|three|four|five|six)\s+(?!and\b|&|%)(?=\S)/);
  if (m) { const n = COUNT[m[1]] || +m[1], unit = UNITS[stem((q.slice(m[0].length).match(/^[a-z]+/) || [''])[0])]; if (n > 0 && (n <= 12 || unit === 'gram' || unit === 'ounce') && n <= 2000) { qty = n; q = q.slice(m[0].length); } }
  let t = words(q), hints = [];
  const real = t.filter(w => !NOISE.has(w)); if (real.length) t = real;
  const food = t.filter(w => !SIZES[w] && !UNITS[w]);
  if (food.length) { hints = t.filter(w => SIZES[w] || UNITS[w]); t = food; }
  return { t: [...new Set(t)], hints, qty };
}
/* For each typed word, which food-name words count as a match, and how strongly. */
function matcher(t, mine) {
  const out = [], N = WORDS.length;
  for (let i = 0; i < t.length; i++) {
    let a = t[i]; const m = new Uint8Array(N), put = (w, n) => { const k = WID.get(w); if (k !== undefined && n > m[k]) { m[k] = n; any = true; } }; let any = false;
    if (!WID.has(a) && a.length > 5) {                // "icedlatte" typed as one word
      for (let k = 3; k <= a.length - 2; k++) { const x = stem(a.slice(0, k)), y = stem(a.slice(k)); if (uses(x) > 20 && uses(y) > 20) { t.splice(i, 1, x, y); a = x; break; } }
    }
    put(a, 30); (SAME[a] || []).forEach(w => put(w, 24));
    if (i + 1 < t.length) put(stem(a + t[i + 1]), 28); if (i) put(stem(t[i - 1] + a), 28);   // "cheese burger" is cheeseburger
    if (a.length > 1) for (let k = 0; k < N; k++) if (m[k] < 12 && WORDS[k].startsWith(a)) { m[k] = 12; any = true; }
    /* a slip: nothing fits, or only a rare word that is probably someone else's typo of a common one */
    const n0 = uses(a), rare = any && n0 < 25 && !mine.has(WID.get(a)) && WID.has(a); if ((!any || rare) && a.length > 3) for (let k = 0; k < N; k++) { const w = WORDS[k]; if (w.length > 3 && VOCAB[k] > (rare ? Math.max(40, 8 * n0) : 1) && (w[0] === a[0] || a.length > 5) && near(a, w, a.length > 6 ? 2 : 1)) m[k] = Math.max(m[k], rare ? 31 : 10); }
    out.push(m);
  }
  return out;
}
/* The portion that fits "medium", "cup", "oz" and so on, or -1. */
function portionFor(f, hints) {
  const ps = portions(f);
  for (const h of hints) {
    if (UNITS[h] === 'gram' || UNITS[h] === 'ounce') { const i = f.u ? -1 : ps.findIndex(p => p[0] === UNITS[h]); if (i >= 0) return i; continue; }
    for (const want of SIZES[h] || [h, UNITS[h]]) {
      let best = -1, len = 99;
      ps.forEach((p, i) => { const l = p[0].toLowerCase().replace(/\s*\(.*/, ''), w = words(l); if (!/^([2-9]|\d\d)/.test(l) && !(want !== 'extra large' && w.includes('extra')) && want.split(' ').every(x => w.includes(x)) && w.length < len) { best = i; len = w.length; } });
      if (best >= 0) return best;
    }
  }
  return -1;
}
/* "half an avocado" or "2 eggs" means whole ones, not cups. */
function wholeOne(f, t) { const each = portions(f).findIndex(p => p.each); if (each >= 0) return each; return portions(f).findIndex(p => /^1 /.test(p[0]) && words(p[0].replace(/\(.*/, '')).some(w => w === 'fruit' || w === 'whole' || t.includes(w))); }
function search(q) {
  const { t, hints, qty } = parse(q); if (!t.length) return [];
  const pick = f => { const i = hints.length ? portionFor(f, hints) : qty ? wholeOne(f, t) : -1; return { f, pi: i < 0 ? f.d || 0 : i, q: qty || 1 }; };
  const mine = S.lib.map(f => index(f, 1)), M = matcher(t, new Set(mine.flatMap(e => e.w)));                                // may split a run-together word in t
  const named = t.some(w => w === 'starbuck' || w === 'dunkin'), n = t.length;
  const first = WID.get(t[0]), filler = new Set([...FILLER].map(w => WID.get(w)));
  const used = new Map(); recents(60).forEach((f, i) => used.set(f.n, 60 - i));
  const full = [], part = [];
  for (const L of [mine, DB]) for (const e of L) {
    let sc = 0, miss = 0, lost = 0;
    for (let i = 0; i < n; i++) {
      let best = 0, at = 0;
      for (let k = 0; k < e.w.length; k++) { const v = M[i][e.w[k]]; if (v > best) { best = v; at = k; } }
      if (best) sc += best - Math.min(Math.max(0, at - (e.chain ? 1 : 0)), 5) * 2;
      else { miss++; lost += 30 + 5 * Math.log((DB.length || 1) / (1 + uses(t[i]))); if (miss * 2 > n || (i === 0 && n === 1)) break; }
    }
    if (miss * 2 > n || (miss && n < 2)) continue;    // at least half the words have to fit
    let extra = 0; for (const w of e.w) if (!filler.has(w)) extra++;
    sc -= Math.max(0, extra - n) * 3 + lost;
    if (e.w[0] === first) sc += 14;
    if (e.heads.includes(t.join(' ')) || e.heads.includes(t.join(''))) sc += 26;          // "egg" should find "Egg, whole" before "Egg burrito"
    if (ODD.test(e.f.n)) sc -= 25;
    for (const h of hints) if (e.w.includes(WID.get(h))) sc += 20;  // "peanut butter cup", "short ribs"
    if (hints.length && portionFor(e.f, hints) >= 0) sc += 12;
    if (e.brand && /\boriginal\b/i.test(e.f.n)) sc += 5;   // the plain one before its novelty flavors
    if (e.own) sc += 60;
    if (e.chain && !named) sc -= e.brand ? 16 : 10;                       // plain foods first unless a shop is named
    if (used.has(e.f.n)) sc += 30 + used.get(e.f.n) / 4;
    (miss ? part : full).push([sc, e]);
  }
  const by = (a, b) => b[0] - a[0] || a[1].f.n.length - b[1].f.n.length;
  if (named && n === 1) return full.map(x => x[1]).filter(e => !e.brand).sort((a, b) => a.f.n.localeCompare(b.f.n)).map(e => pick(e.f));   // a shop on its own lists its whole menu
  const out = full.sort(by).slice(0, 60); if (out.length < 8) out.push(...part.sort(by).slice(0, 15 - out.length));   // near misses fill in when little fits exactly
  return out.map(x => pick(x[1].f));
}
/* An early food list called a splash of milk "1 typical serving". Swap in the corrected portions wherever that was saved. */
function repair() {
  const by = new Map(DB.map(e => [e.f.n, e.f])); let n = 0;
  const fix = it => {
    if (it.f.id || it.f.u) return; const i = it.f.p.findIndex(p => p[0] === '1 typical serving'), now = i < 0 ? 0 : by.get(it.f.n);
    if (!now || now.p.some(p => p[0] === '1 typical serving' && p[1] === it.f.p[i][1])) return;
    const mine = portions(it.f)[it.pi] || it.f.p[0], next = i === it.pi ? now.p.findIndex(p => p[1] === mine[1] && p[1] > 0) : portions(now).findIndex(p => p[0] === mine[0]);
    if (i !== it.pi && next < 0) return;
    it.f = now; it.pi = Math.max(0, next); n++;
  };
  Object.values(S.days).forEach(d => d.food.forEach(fix)); S.meals.forEach(m => m.items.forEach(fix));
  if (n) { save(); if (!dlg.open) render(); }
}
function recents(max) {
  const m = new Map();
  for (const k of Object.keys(S.days).sort().reverse()) {
    for (const it of [...S.days[k].food].reverse()) if (!it.f.v[7] && !m.has(it.f.n)) m.set(it.f.n, it.f);
    if (m.size >= max) break;
  }
  return [...m.values()].slice(0, max);
}

/* ---------- celebrations ---------- */
let partyT = 0, raf = 0;
function party(title, sub, big, pic = 'star') {
  const p = $('#party'), c = $('canvas', p);
  clearTimeout(partyT); cancelAnimationFrame(raf);
  if (p.matches(':popover-open')) p.hidePopover();
  $('.cheer', p).innerHTML = `<span class="medal"><i class="rays"></i><i class="seal"></i>${art(pic)}</span><b>${esc(title)}</b>${esc(sub)}`;
  p.classList.toggle('low', !!big);
  p.showPopover();                                    // top layer, so it also covers an open sheet
  partyT = setTimeout(() => { cancelAnimationFrame(raf); p.hidePopover(); }, 4200);
  const x = c.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
  c.width = W * dpr; c.height = H * dpr; x.scale(dpr, dpr);
  if (calm.matches) return;
  const kinds = [lemon, pea, tomato, leaf, blueberry];
  const bits = Array.from({ length: big ? 150 : 90 }, (_, i) => {
    const side = i % 2 ? 1 : -1, a = -Math.PI / 2 - side * (.15 + Math.random() * .7), v = 420 + Math.random() * 520;
    return { x: side < 0 ? W * .92 : W * .08, y: H * .8, vx: Math.cos(a) * v * Math.min(1, W / 700 + .25), vy: Math.sin(a) * v, r: 9 + Math.random() * 14, a: Math.random() * 6, s: (Math.random() - .5) * 9, f: kinds[i % 5], d: Math.random() * (big ? .9 : .3) };
  });
  let t0 = performance.now(), last = t0;
  const step = now => {
    const t = (now - t0) / 1000, dt = Math.min(.04, (now - last) / 1000); last = now;
    x.clearRect(0, 0, W, H); x.globalAlpha = Math.max(0, Math.min(1, (4 - t) / .8));
    for (const b of bits) {
      if (t < b.d) continue;
      b.vy += 620 * dt; b.vx *= 1 - .6 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.s * dt;
      x.save(); x.translate(b.x, b.y); x.rotate(b.a); b.f(x, b.r); x.restore();
    }
    if (t < 4) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
const disc = (x, r, c, X = 0, Y = 0) => { x.fillStyle = c; x.beginPath(); x.arc(X, Y, r, 0, 7); x.fill(); };
function lemon(x, r) { disc(x, r, '#f2b632'); disc(x, r * .84, '#fff6d6'); x.fillStyle = '#ffd95c'; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; x.beginPath(); x.moveTo(Math.cos(a + .39) * r * .1, Math.sin(a + .39) * r * .1); x.arc(0, 0, r * .74, a + .07, a + .72); x.fill(); } }
function pea(x, r) { disc(x, r * .55, '#5fae45'); disc(x, r * .16, '#c9edb2', -r * .18, -r * .18); }
function tomato(x, r) { disc(x, r, '#d63b2a'); disc(x, r * .8, '#f0705c'); for (let i = 0; i < 3; i++) { const a = i * 2.1; disc(x, r * .27, '#b82818', Math.cos(a) * r * .42, Math.sin(a) * r * .42); } }
function leaf(x, r) { x.fillStyle = '#3f8a34'; x.beginPath(); x.moveTo(-r, 0); x.quadraticCurveTo(0, -r, r, 0); x.quadraticCurveTo(0, r, -r, 0); x.fill(); x.strokeStyle = '#9fd48a'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(-r * .8, 0); x.lineTo(r * .7, 0); x.stroke(); }
function blueberry(x, r) { disc(x, r * .65, '#2148c0'); disc(x, r * .22, '#14233b'); }

function checkGoals(k) {
  const d = day(k), st = stat(k), w = weekStat(k), g = S.goals, wins = [];
  if (k === today()) d.g = g.kcal;
  if (g.protein && st.n[1] >= g.protein && !d.won.protein) { d.won.protein = 1; wins.push(['Protein goal met', `${fmt(st.n[1])} g. Your muscles say thank you.`, 'egg']); }
  if (g.fiber && st.n[4] >= g.fiber && !d.won.fiber) { d.won.fiber = 1; wins.push(['Fiber goal met', `${fmt(st.n[4])} g today. Most people never get there.`, 'broccoli']); }
  const wk = weekOf(k);
  if (g.ex && w.mins >= g.ex && !wk.some(x => peek(x).won.ex)) { d.won.ex = 1; wins.push(['Exercise goal met', `${fmt(w.mins)} minutes this week. You showed up.`, 'shoe']); }
  save();
  if (wins.length) party(wins.map(x => x[0]).join(' + '), wins[0][1], false, wins[0][2]);
}
/* An undo or delete can drop a day back under a goal, so it can be earned again. */
function revoke(k) {
  const d = S.days[k]; if (!d) return; const n = stat(k).n;
  if (n[1] < S.goals.protein) delete d.won.protein;
  if (n[4] < S.goals.fiber) delete d.won.fiber;
  if (weekStat(k).mins < S.goals.ex) weekOf(k).forEach(x => S.days[x] && delete S.days[x].won.ex);
}
/* Goals about staying under a limit can only be judged when the day or week is over. */
function catchUp() {
  const t = today(), y = shift(t, -1); if (S.seen === t) return;
  const wins = [], sy = stat(y);
  if (S.seen && peek(y).food.length && !peek(y).wrap && kcalMet(sy)) wins.push(`You finished yesterday ${fmt(sy.left)} calories under your goal.`);
  const lw = shift(monday(t), -7), w = weekStat(lw);
  if (S.seen && S.seen < monday(t) && w.any && S.goals.drinks && w.drinks <= S.goals.drinks) wins.push(w.drinks < .05 ? 'No alcohol at all last week.' : `Last week you kept to ${r1(w.drinks)} drinks, within your limit of ${S.goals.drinks}.`);
  S.seen = t; save();
  if (wins.length) { open(() => winsView('Nice work' + (S.profile.name ? ', ' + S.profile.name : ''), wins.map(x => [1, x]))); party('You did it', wins.length > 1 ? `${wins.length} goals met` : 'Goal met', true); }
}

/* ---------- sheet ---------- */
const dlg = $('#sheet'), box = $('#view'); let stack = [];
function draw() { box.innerHTML = ''; stack[stack.length - 1](); box.scrollTop = 0; }
function open(fn) { stack = [fn]; if (!dlg.open) dlg.showModal(); draw(); }
function push(fn) { stack.push(fn); draw(); }
function pop() { stack.pop(); if (stack.length) draw(); else dlg.close(); }
dlg.addEventListener('close', () => { stack = []; const t = $('.toast', dlg); if (t) document.body.append(t); render(); });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const head = (title, extra = '') => `<div class="top"><div class="row">${stack.length > 1 ? `<button class="ico" data-a="pop" aria-label="Back">${ICON.back}</button>` : ''}<h2>${esc(title)}</h2><button class="ico" data-a="close" aria-label="Close">${ICON.x}</button></div>${extra}</div>`;
let toastT = 0;
function toast(msg, undo) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.innerHTML = `<span>${esc(msg)}</span>`;
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { undo(); save(); t.remove(); render(); }; t.append(b); }
  (dlg.open ? dlg : document.body).append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 5000);
}

/* ---------- logging ---------- */
function logItems(items, s, label) {
  const k = cur, ids = [];
  for (const it of items) { const id = uid(); ids.push(id); day(k).food.push({ id, s: it.s ?? s, f: it.f, pi: it.pi, q: it.q }); }
  toast(`Added ${label}`, () => { day(k).food = day(k).food.filter(x => !ids.includes(x.id)); });
  checkGoals(k); render();
}
/* ctx: {s: slot} logs to the day being viewed; {meal, onAdd} adds to a saved meal being built */
function put(ctx, it) {
  if (ctx.meal) { ctx.meal.items.push(it); toast(`Added to ${ctx.meal.name || 'this meal'}`); }
  else logItems([it], ctx.s, it.f.n);
}
const kcalOf = it => fmt(nut(it)[0]);
const foodRow = (it, i, act) => { const f = it.f; return `<li><button class="item" data-i="${i}" data-do="open">${art(artOf(f.n))}<span>${esc(f.n)}<small>${esc(qtyText(it))}</small></span><b>${kcalOf(it)} cal</b></button><button class="ico" data-i="${i}" data-do="${act}" aria-label="Quick add ${esc(f.n)}">${ICON.plus}</button></li>`; };

function addView(ctx) {
  let q = '', shown = [];
  return function view() {
    const seg = ctx.meal ? '' : `<div class="seg" role="group" aria-label="Add to" style="margin-top:8px">${SLOTS.slice(0, 4).map((s, i) => `<button data-s="${i}" aria-pressed="${ctx.s === i}">${s}</button>`).join('')}</div>`;
    box.innerHTML = head(ctx.meal ? `Add to ${ctx.meal.name || 'meal'}` : `Add food${cur === today() ? '' : ' · ' + dayName(cur)}`, seg + `<input type="search" id="q" placeholder="Search foods" aria-label="Search foods" autocomplete="off" enterkeyhint="search" value="${esc(q)}" style="margin-top:10px">`) + '<div id="res"></div>';
    const res = $('#res', box), inp = $('#q', box);
    const list = () => {
      if (q.trim()) {
        shown = search(q);
        res.innerHTML = (shown.length ? `<ul class="list" style="margin:0">${shown.map((f, i) => foodRow(f, i, 'quick')).join('')}</ul>` : `<p class="empty">${dbState === 'loading' ? 'Loading the food library…' : dbState === 'fail' ? 'The food library did not load. Check your connection and reopen the app.' : brands ? 'Nothing in the library matches that.' : 'Still loading packaged brands…'}</p>`)
          + `<button class="btn wide" data-do="new">Create “${esc(q.trim())}”</button><button class="btn wide" data-do="scan">${CAM}Scan its nutrition label</button>`;
      } else {
        const rec = recents(15); shown = [...rec, ...S.lib.filter(f => !rec.some(r => r.n === f.n))].map(one);
        const meals = ctx.meal || !S.meals.length ? '' : `<h3 style="margin-top:12px">Saved meals</h3><ul class="list">${S.meals.map((m, i) => `<li><button class="item" data-i="${i}" data-do="meal">${plateOf(m.items, 'tiny')}<span>${esc(m.name)}<small>${m.items.length} item${m.items.length === 1 ? '' : 's'}</small></span><b>${fmt(sum(m.items)[0])} cal</b></button><button class="ico" data-i="${i}" data-do="meal" aria-label="Add ${esc(m.name)}">${ICON.plus}</button></li>`).join('')}</ul>`;
        const shops = `<div class="chips pics"><button data-do="shop" data-i="0">${art('frappe')}<span>Starbucks<small>Full menu</small></span></button><button data-do="shop" data-i="1">${art('donut')}<span>Dunkin’<small>Full menu</small></span></button></div>`;
        res.innerHTML = `<button class="btn wide scan" data-do="scan">${CAM}Scan a nutrition label</button>` + shops + meals + (shown.length ? `<h3 style="margin-top:16px">Recent and your own foods</h3><ul class="list">${shown.map((f, i) => foodRow(f, i, 'quick')).join('')}</ul>` : `<p class="empty">Try “scrambled eggs”, “latte” or “chicken burrito”. Foods you use show up here for next time.</p>`)
          + `<button class="btn wide" data-do="new">Create a new food</button>`;
      }
    };
    list();
    let wait; inp.oninput = () => { q = inp.value; clearTimeout(wait); wait = setTimeout(() => { if (inp.isConnected) list(); }, 90); };
    const onFoods = () => { if (inp.isConnected) { if (q.trim()) list(); } else document.removeEventListener('foods', onFoods); }; document.addEventListener('foods', onFoods);
    if (!('ontouchstart' in window) || ctx.focus) inp.focus();
    box.onclick = e => {
      const s = e.target.closest('[data-s]'); if (s) { ctx.s = +s.dataset.s; box.querySelectorAll('[data-s]').forEach(b => b.setAttribute('aria-pressed', b === s)); return; }
      const b = e.target.closest('[data-do]'); if (!b) return; const i = +b.dataset.i;
      if (b.dataset.do === 'open') push(foodView(ctx, shown[i]));
      if (b.dataset.do === 'quick') put(ctx, { ...shown[i] });
      if (b.dataset.do === 'meal') logItems(S.meals[i].items, ctx.s, S.meals[i].name);
      if (b.dataset.do === 'shop') { q = inp.value = ['Starbucks ', 'Dunkin’ '][i]; list(); inp.focus(); }
      const made = f => { q = ''; stack.pop(); push(foodView(ctx, { f, pi: 0, q: 1 })); };
      if (b.dataset.do === 'new') push(newFood(q.trim(), null, made));
      if (b.dataset.do === 'scan') { const name = q.trim(); push(scanView(r => { stack.pop(); push(newFood(name, null, made, r)); })); }
    };
  };
}
/* Food detail. edit = {save, remove} when changing something already logged. */
function foodView(ctx, src, edit) {
  const it = { ...src };
  return function view() {
    const f = it.f, ps = portions(f);
    box.innerHTML = head(f.n) + `<div class="show cloth"><div class="dish">${art(artOf(f.n))}</div></div>
      ${edit && ctx.s !== undefined && ctx.s < 4 ? `<label class="f">Meal<select id="slot">${SLOTS.slice(0, 4).map((s, i) => `<option value="${i}" ${ctx.s === i ? 'selected' : ''}>${s}</option>`).join('')}</select></label>` : ''}
      <label class="f">Portion<select id="pi">${ps.map((p, i) => `<option value="${i}" ${i === it.pi ? 'selected' : ''}>${esc(p[0])}${f.u || p[1] === 1 || p[0] === 'ounce' ? '' : ` (${p[1] < 10 ? r1(p[1]) : fmt(p[1])} g)`}</option>`).join('')}</select></label>
      <label class="f" for="qn">How many</label>
      <div class="qty"><button class="btn" data-q="-1" aria-label="Less">−</button><input id="qn" inputmode="decimal" value="${r1(it.q)}"><button class="btn" data-q="1" aria-label="More">+</button></div>
      <div id="tot"></div>${/^(Starbucks|Dunkin)/.test(f.n) && f.d !== undefined ? `<p class="mute" style="margin-top:8px">Standard recipe${f.n[0] === 'S' ? ', usually 2% milk' : ''}. A different milk or extra syrup changes it.</p>` : ''}
      <button class="btn main wide" id="go">${edit ? 'Save changes' : ctx.meal ? 'Add to meal' : 'Add to ' + (cur === today() ? 'today' : dayName(cur))}</button>
      ${edit ? `<button class="btn wide" id="rm">Remove</button>` : ''}
      ${!ctx.meal && !edit ? `<button class="btn wide" id="sv">Add to a saved meal</button>` : ''}
      ${f.id && S.lib.some(x => x.id === f.id) ? `<button class="link" id="ed">Edit this food</button>` : ''}`;
    const tot = () => { const n = nut(it); $('#tot', box).innerHTML = `<div class="tot num"><span><b>${fmt(n[0])}</b>calories</span><span><b>${r1(n[1])}g</b>protein</span><span><b>${r1(n[2])}g</b>carbs</span><span><b>${r1(n[3])}g</b>fat</span></div><p class="mute" style="margin-top:8px">Fiber ${r1(n[4])} g · Sugar ${r1(n[5])} g · Sodium ${fmt(n[6])} mg${n[7] > .5 ? ` · ${r1(n[7] / 14)} standard drinks` : ''}</p>`; };
    tot();
    const qn = $('#qn', box);
    qn.onfocus = () => qn.select();
    qn.oninput = () => { it.q = num(qn.value); tot(); };
    $('#pi', box).onchange = e => { const was = grams(it), big = ps[it.pi][1] > 5; it.pi = +e.target.value; const name = ps[it.pi][0]; it.q = !f.u && (name === 'gram' || name === 'ounce') && big ? r1(was / ps[it.pi][1]) : name !== 'gram' && ps[it.pi][1] > 5 && !big ? 1 : it.q; qn.value = r1(it.q); tot(); };
    box.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.q) { const st = portions(f)[it.pi][0] === 'gram' ? 10 : .5; it.q = Math.max(st, r1(it.q + st * b.dataset.q)); qn.value = it.q; tot(); bump($('.show .fi', box)); }
      if (b.id === 'go') {
        if (!it.q) { qn.focus(); return toast('Enter how many you had.'); }
        const out = { f, pi: it.pi, q: it.q };
        if (edit) { const sl = $('#slot', box); edit.save({ ...out, s: sl ? +sl.value : ctx.s }); pop(); }
        else { pop(); put(ctx, out); if (ctx.meal) draw(); }
      }
      if (b.id === 'rm') { edit.remove(); pop(); }
      if (b.id === 'sv') push(pickMeal({ f, pi: it.pi, q: it.q || 1 }));
      if (b.id === 'ed') push(newFood('', f, nf => { it.f = nf; it.pi = 0; pop(); }));
    };
  };
}
function pickMeal(it) {
  return () => {
    box.innerHTML = head('Add to a saved meal') + `<ul class="list">${S.meals.map((m, i) => `<li><button class="item" data-i="${i}"><span>${esc(m.name)}</span><b>${fmt(sum(m.items)[0])} cal</b></button></li>`).join('')}</ul><button class="btn wide" data-i="-1">Start a new meal with this</button>`;
    box.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const i = +b.dataset.i; if (i < 0) { stack.pop(); push(mealView({ id: uid(), name: '', items: [it] }, true)); } else { S.meals[i].items.push(it); save(); pop(); toast(`Added to ${S.meals[i].name}`); } };
  };
}
const CAM = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.6"/></svg>';
/* Photo of a nutrition label in, numbers out. done(reading) gets what scanLabel returns, plus the photo's url. */
function scanView(done) {
  let on = 1;
  const view = () => {
    box.innerHTML = head('Scan a nutrition label') + `<p class="mute">Lay the package flat in good light and fill the picture with the label.</p>
      <label class="btn main wide pick">${CAM}Take a photo<input type="file" accept="image/*" capture="environment"></label><label class="btn wide pick">Choose a photo<input type="file" accept="image/*"></label>
      <div id="shot"></div><p class="err" role="alert"></p><p class="mute">The photo is read on this device. It is not uploaded or saved.</p>`;
    box.onclick = null;
    const err = $('.err', box), shot = $('#shot', box), live = () => on && shot.isConnected;
    box.querySelectorAll('[type=file]').forEach(i => i.onchange = async () => {
      const file = i.files[0]; i.value = ''; if (!file || view.busy) return; err.textContent = ''; view.busy = 1; let ph;
      const picks = box.querySelectorAll('.pick'); picks.forEach(p => p.hidden = true);
      try {
        ph = await photo(file); if (!live()) return;
        shot.innerHTML = `<div class="shot"><img src="${ph.url}" alt="Your photo"><i></i></div><div class="scanbar"><i style="width:0"></i></div><p class="mute" role="status">Getting the reader ready</p>`;
        const bar = $('.scanbar i', shot), st = $('[role=status]', shot);
        const r = await scanLabel(ph.im, (s, p) => { if (st.textContent !== s) st.textContent = s; bar.style.width = Math.round(p * 100) + '%'; });
        if (!live()) return;
        if (r.got < 3) throw Error('label');
        r.url = ph.url; done(r);
      } catch (e) {
        if (ph) URL.revokeObjectURL(ph.url); if (!live()) return;
        shot.innerHTML = ''; picks.forEach(p => p.hidden = false);
        err.textContent = e.message === 'label' ? 'I couldn’t find the nutrition numbers in that photo. Try again closer, straight on, and without glare.' : e.message === 'photo' ? 'That picture couldn’t be opened. Try a different one.' : 'The label reader didn’t load. Check your connection and try again.';
      } finally { view.busy = 0; }
    });
  };
  return view;
}
function newFood(name, old, done, read) {
  let draft = null;                                   // what was typed, kept while the scanner is open
  return function form() {
    const g = read ? read.grams : old && !old.u ? old.p[0][1] : 0, k = old ? old.p[0][1] / 100 : 1, v = i => read ? read.v[i] ?? '' : old ? r1(old.v[i] * k) : '';
    const rescan = () => { draft = Object.fromEntries(new FormData($('form', box))); push(scanView(r => { read = r; draft = { n: draft.n }; pop(); })); };
    box.innerHTML = head(old ? 'Edit food' : 'New food') + (read ? `<div class="shot"><img src="${read.url}" alt="The label you photographed"></div><p class="check"><b>${read.v.some(x => x === null) ? 'Some numbers couldn’t be read.' : read.agree ? 'Filled in from your photo.' : 'These numbers don’t quite add up.'}</b> Please check them against the label.</p>` : '') + `<button class="btn wide scan" type="button" id="sc">${CAM}${read ? 'Scan again' : 'Fill in from a photo of the label'}</button><form>
      <label class="f">Name<input name="n" required maxlength="80" value="${esc(old ? old.n : name)}"></label>
      <div class="g2"><label class="f">One serving is<input name="l" placeholder="1 bar" maxlength="40" value="${esc(read && read.serving || (old ? old.p[0][0] : ''))}"></label>
      <label class="f">Grams <small>(if known)</small><input name="g" inputmode="decimal" value="${g || ''}"></label></div>
      <label class="f">Calories per serving<input name="v0" inputmode="decimal" required value="${v(0)}"></label>
      <div class="g3"><label class="f">Protein g<input name="v1" inputmode="decimal" value="${v(1)}"></label><label class="f">Carbs g<input name="v2" inputmode="decimal" value="${v(2)}"></label><label class="f">Fat g<input name="v3" inputmode="decimal" value="${v(3)}"></label>
      <label class="f">Fiber g<input name="v4" inputmode="decimal" value="${v(4)}"></label><label class="f">Sugar g<input name="v5" inputmode="decimal" value="${v(5)}"></label><label class="f">Sodium mg<input name="v6" inputmode="decimal" value="${v(6)}"></label></div>
      <p class="err" role="alert"></p><button class="btn main wide">Save to my foods</button></form>
      ${old ? '<button class="btn wide" id="rm">Remove from my foods</button>' : ''}`;
    if (draft) for (const x in draft) $(`[name=${x}]`, box).value = draft[x];
    if (read) for (let i = 0; i < 7; i++) if (read.v[i] === null) $(`[name=v${i}]`, box).classList.add('miss');
    if (!old && !read) $(name ? '[name=l]' : '[name=n]', box).focus();
    box.onclick = e => { if (e.target.closest('#sc')) return rescan(); if (e.target.id === 'rm') { S.lib = S.lib.filter(x => x.id !== old.id); save(); dlg.close(); toast(`Removed ${old.n}`, () => S.lib.push(old)); } };
    $('form', box).onsubmit = e => {
      e.preventDefault(); const d = new FormData(e.target), g = num(d.get('g')), per = g || 100, n = d.get('n').trim();
      if (!n) return $('.err', box).textContent = 'Give the food a name.';
      if (!/^\s*\d*\.?\d+\s*$/.test(d.get('v0'))) return $('.err', box).textContent = 'Enter calories as a number, such as 180.';
      const f = { id: old ? old.id : uid(), n, v: [0, 1, 2, 3, 4, 5, 6].map(i => num(d.get('v' + i)) * 100 / per).concat(old ? old.v[7] * k * 100 / per : 0), p: [[d.get('l').trim() || '1 serving', per]] };
      if (!g) f.u = 1;
      const i = S.lib.findIndex(x => x.id === f.id); if (i < 0) S.lib.unshift(f); else S.lib[i] = f;
      save(); done(f); toast('Saved to your foods');
    };
  };
}
function mealView(src, fresh) {
  const m = { ...src, items: src.items.map(x => ({ ...x })) };
  return function view() {
    const n = sum(m.items);
    box.innerHTML = head(fresh ? 'New saved meal' : 'Edit meal') + `<label class="f" style="margin-top:4px">Name<input id="mn" maxlength="60" placeholder="Weekday breakfast" value="${esc(m.name)}"></label>
      <label class="f">Usually eaten as<select id="ms"><option value="">Whatever fits the time of day</option>${SLOTS.slice(0, 4).map((s, i) => `<option value="${i}" ${m.s === i ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <div class="row sp" style="margin-top:18px"><h3>What’s in it</h3><span class="mute num">${fmt(n[0])} cal · ${r1(n[1])} g protein</span></div>
      ${m.items.length ? `<ul class="list">${m.items.map((it, i) => `<li><button class="item" data-i="${i}">${art(artOf(it.f.n))}<span>${esc(it.f.n)}<small>${esc(qtyText(it))}</small></span><b>${kcalOf(it)} cal</b></button></li>`).join('')}</ul>` : '<p class="empty">Nothing yet. Search for the foods you usually have together.</p>'}
      <button class="btn wide" id="af">Add food</button><p class="err" role="alert"></p><button class="btn main wide" id="ok">Save meal</button>${fresh ? '' : '<button class="btn wide" id="rm">Delete meal</button>'}`;
    $('#mn', box).oninput = e => m.name = e.target.value;
    $('#ms', box).onchange = e => { if (e.target.value === '') delete m.s; else m.s = +e.target.value; };
    box.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'af') push(addView({ meal: m }));
      if (b.dataset.i) { const i = +b.dataset.i; push(foodView({ meal: m }, m.items[i], { save: x => { delete x.s; m.items[i] = x; }, remove: () => m.items.splice(i, 1) })); }
      if (b.id === 'ok') {
        if (!m.name.trim() || !m.items.length) return $('.err', box).textContent = m.items.length ? 'Give the meal a name.' : 'Add at least one food first.';
        m.name = m.name.trim(); const i = S.meals.findIndex(x => x.id === m.id); if (i < 0) S.meals.push(m); else S.meals[i] = m;
        save(); if (stack.length > 1) pop(); else dlg.close(); toast(`Saved ${m.name}`);
      }
      if (b.id === 'rm') { S.meals = S.meals.filter(x => x.id !== m.id); save(); dlg.close(); toast(`Deleted ${m.name}`, () => S.meals.push(src)); }
    };
  };
}

/* ---------- alcohol ---------- name, serving, standard drinks (14 g), kcal, carbs */
const DRINKS = [['Red wine', '5 oz glass', 1.1, 125, 4], ['White wine', '5 oz glass', 1.05, 121, 4], ['Sparkling wine', '5 oz glass', 1, 105, 3], ['Beer', '12 oz', 1, 153, 13], ['Light beer', '12 oz', .85, 103, 6], ['IPA', '12 oz', 1.35, 200, 16], ['Hard seltzer', '12 oz can', 1, 100, 2], ['Spirit, straight', '1.5 oz shot', 1, 97, 0], ['Gin and tonic', '1 glass', 1, 170, 16], ['Vodka soda', '1 glass', 1, 97, 0], ['Margarita', '1 glass', 1.3, 210, 16], ['Old fashioned', '1 glass', 1.3, 160, 5]];
const drinkFood = (n, l, std, k, c) => ({ n, v: [k, 0, c, 0, 0, 0, 0, std * 14], p: [[l, 100]], u: 1 });
function drinkView() {
  const w = weekStat(cur), lim = S.goals.drinks;
  box.innerHTML = head('Add a drink') + `<p class="mute">${r1(w.drinks)} standard drinks this week${lim ? ` of your ${lim} limit` : ''}.</p>
    <div class="chips pics">${DRINKS.map((d, i) => `<button data-i="${i}">${art(artOf(d[0]))}<span>${d[0]}<small>${d[1]} · ${d[3]} cal</small></span></button>`).join('')}</div>
    <h3 style="margin-top:24px">Something else</h3><form><label class="f">Name<input name="n" maxlength="60" placeholder="Mulled wine"></label>
    <div class="g3"><label class="f">Ounces<input name="oz" inputmode="decimal" required></label><label class="f">Alcohol %<input name="abv" inputmode="decimal" required></label><label class="f">Calories<input name="k" inputmode="decimal" placeholder="auto"></label></div>
    <p class="mute" id="est" style="margin-top:8px">Left on auto, calories count the alcohol only, not sugar or mixers.</p><button class="btn main wide">Add drink</button></form>
    <button class="btn wide" id="soft">Search coffee, juice and other drinks</button>`;
  const f = $('form', box), std = () => num(f.oz.value) * num(f.abv.value) / 60;
  f.oninput = () => { if (std()) { $('#est', box).textContent = `${r1(std())} standard drinks, about ${fmt(std() * 97)} calories from alcohol.`; } };
  f.onsubmit = e => { e.preventDefault(); if (!std()) return toast('Enter the ounces and alcohol %.'); if (num(f.abv.value) > 96) return toast('Alcohol % looks too high.'); logItems([{ f: drinkFood(f.n.value.trim() || 'Drink', `${r1(num(f.oz.value))} oz`, std(), num(f.k.value) || std() * 97, 0), pi: 0, q: 1 }], 4, f.n.value.trim() || 'drink'); dlg.close(); };
  box.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.i) { const d = DRINKS[b.dataset.i]; logItems([{ f: drinkFood(...d), pi: 0, q: 1 }], 4, d[0]); dlg.close(); } if (b.id === 'soft') push(addView({ s: 4, focus: 1 })); };
}

/* ---------- exercise ---------- MET values rounded from the Compendium of Physical Activities */
const MOVES = [['Walking, easy', 2.8], ['Walking, brisk', 4.3], ['Hiking', 6], ['Jogging', 7], ['Running', 9.8], ['Cycling, easy', 4], ['Cycling, steady', 6.8], ['Spin class', 8.5], ['Swimming', 5.8], ['Strength training', 3.5], ['HIIT or circuits', 8], ['Yoga', 2.5], ['Pilates', 3], ['Dancing', 5], ['Elliptical', 5], ['Rowing machine', 4.8], ['Stair climber', 9], ['Tennis', 7.3], ['Pickleball', 4.1], ['Gardening', 3.8], ['Housework', 3.3], ['Something else', 4]];
const burnFor = (met, min) => (met - 1) * (lastW() || 155) / KG * min / 60;   // minus resting burn, which the calorie goal already covers
function moveView(old) {
  return () => {
    const s = { i: old ? Math.max(0, MOVES.findIndex(m => m[0] === old.n)) : 1, m: old ? old.m : 30, auto: !old };
    if (old && !MOVES.some(m => m[0] === old.n)) s.i = MOVES.length - 1;
    box.innerHTML = head(old ? 'Edit exercise' : 'Add exercise') + `<form><label class="f" style="margin-top:4px">Activity<select name="a">${MOVES.map((m, i) => `<option value="${i}" ${i === s.i ? 'selected' : ''}>${m[0]}</option>`).join('')}</select></label>
      <label class="f" id="nm">What was it?<input name="n" maxlength="50" value="${esc(old && s.i === MOVES.length - 1 ? old.n : '')}"></label>
      <label class="f">Minutes<input name="m" inputmode="numeric" value="${s.m}"></label><div class="chips">${[10, 20, 30, 45, 60].map(x => `<button type="button" data-m="${x}">${x} min</button>`).join('')}</div>
      <label class="f">Calories burned<input name="k" inputmode="numeric" value="${old ? Math.round(old.k) : ''}"></label>
      <p class="mute" style="margin-top:8px">Estimated ${lastW() ? 'from your latest weight' : 'for 155 lb until you log a weight'}, not counting what you’d burn at rest. Type over it if your watch says otherwise.</p>
      <button class="btn main wide">${old ? 'Save changes' : 'Add exercise'}</button></form>${old ? '<button class="btn wide" id="rm">Remove</button>' : ''}`;
    const f = $('form', box), k = cur;
    const est = () => { $('#nm', box).hidden = +f.a.value !== MOVES.length - 1; if (s.auto) f.k.value = Math.round(burnFor(MOVES[f.a.value][1], num(f.m.value))); };
    est(); f.a.onchange = f.m.oninput = () => { s.auto = true; est(); }; f.k.oninput = () => s.auto = false;
    f.onsubmit = e => {
      e.preventDefault(); const m = num(f.m.value); if (!m) return toast('Enter how many minutes.');
      const last = +f.a.value === MOVES.length - 1, x = { id: old ? old.id : uid(), n: last && f.n.value.trim() || MOVES[f.a.value][0], m, k: num(f.k.value) }, d = day(k);
      if (old) d.ex = d.ex.map(y => y.id === old.id ? x : y); else d.ex.push(x);
      dlg.close(); if (!old) toast(`Added ${x.n}`, () => { d.ex = d.ex.filter(y => y.id !== x.id); }); checkGoals(k); render();
    };
    box.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.m) { f.m.value = b.dataset.m; s.auto = true; est(); } if (b.id === 'rm') { const d = day(k); d.ex = d.ex.filter(y => y.id !== old.id); save(); dlg.close(); toast(`Removed ${old.n}`, () => d.ex.push(old)); } };
  };
}

/* ---------- weight ---------- */
function weightView() {
  const u = S.profile.unit, has = S.weights[cur];
  box.innerHTML = head('Log weight') + `<form><div class="g2"><label class="f">Weight (${u})<input name="w" inputmode="decimal" required value="${has ? showW(has) : ''}" placeholder="${lastW() ? showW(lastW()) : ''}"></label><label class="f">Date<input type="date" name="d" value="${cur}" max="${today()}"></label></div><button class="btn main wide">Save weight</button></form>
    ${wKeys().length ? `<h3 style="margin-top:22px">Past entries</h3><ul class="list">${wKeys().reverse().slice(0, 60).map(k => `<li><span class="item"><span>${say(k, { month: 'short', day: 'numeric', year: 'numeric' })}</span><b>${showW(S.weights[k])} ${u}</b></span><button class="ico" data-k="${k}" aria-label="Delete ${say(k)}">${ICON.x}</button></li>`).join('')}</ul>` : ''}`;
  const f = $('form', box); f.w.focus();
  f.onsubmit = e => { e.preventDefault(); const lb = readW(f.w.value), k = f.d.value; if (lb < 40 || lb > 1000) return toast(`Enter a weight in ${u}.`); if (!k || k > today()) return toast('Pick a date up to today.'); setWeight(k, lb); };
  box.onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k, was = S.weights[k]; delete S.weights[k]; save(); draw(); toast('Entry deleted', () => { S.weights[k] = was; if (stack.length) draw(); }); };
}
function setWeight(k, lb) {
  S.weights[k] = lb; const g = S.goals; dlg.close();
  if (g.weight && !g.wStart) g.wStart = lb;
  const newest = wKeys().pop() === k; let done = false;
  if (newest && g.weight && g.wStart !== g.weight) {
    const dir = Math.sign(g.weight - g.wStart), moved = (lb - g.wStart) * dir, unit = S.profile.unit === 'kg' ? 2 * KG : 5, mile = Math.floor(moved / unit + 1e-6);
    if (moved >= Math.abs(g.weight - g.wStart) - 1e-6 && !g.wWon) { g.wWon = 1; done = true; party('Goal weight reached', `${showW(lb)} ${S.profile.unit}. All that patience paid off.`, true, 'scale'); }
    else if (!g.wWon && mile > (g.wMile || 0)) { g.wMile = mile; done = true; party(`${mile * (unit === 5 ? 5 : 2)} ${S.profile.unit} closer`, 'A real milestone. Keep going at your own pace.', false, 'scale'); }
  }
  save(); render(); if (!done) toast('Weight logged');
}

/* ---------- wrap up ---------- */
const mark = ok => ok ? '<svg viewBox="0 0 26 26" aria-label="Met"><circle cx="13" cy="13" r="13" fill="var(--pea)"/><path d="M7 13.5l4 4 8-9" fill="none" stroke="var(--card)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '<svg viewBox="0 0 26 26" aria-label="Not this time"><circle cx="13" cy="13" r="11.5" fill="none" stroke="var(--line)" stroke-width="3"/></svg>';
function winsView(title, rows, note = '') { box.innerHTML = head(title) + (note ? `<p>${note}</p>` : '') + `<ul class="wins">${rows.map(r => `<li>${mark(r[0])}<span>${esc(r[1])}</span></li>`).join('')}</ul><button class="btn main wide" data-a="close">Done</button>`; box.onclick = null; }
function wrap() {
  const st = stat(cur), g = S.goals, d = day(cur), w = weekStat(cur), low = !enough(st), met = kcalMet(st); d.wrap = 1; d.g = st.goal; save();
  const rows = [[met, low ? `${fmt(st.n[0])} calories logged` : st.left >= 0 ? `Calories: ${fmt(st.left)} under your goal` : `Calories: ${fmt(-st.left)} over your goal`]];
  if (g.protein) rows.push([st.n[1] >= g.protein, `Protein: ${fmt(st.n[1])} of ${g.protein} g`]);
  if (g.fiber) rows.push([st.n[4] >= g.fiber, `Fiber: ${fmt(st.n[4])} of ${g.fiber} g`]);
  if (g.ex) rows.push([w.mins >= g.ex, `Exercise: ${fmt(w.mins)} of ${g.ex} minutes this week`]);
  if (g.drinks) rows.push([w.drinks <= g.drinks, `Drinks: ${r1(w.drinks)} this week, limit ${g.drinks}`]);
  const nm = S.profile.name ? ', ' + S.profile.name : '';
  open(() => winsView(met ? `You met your goal${nm}` : low ? 'That looks like a light day' : `Day logged${nm}`, rows, low ? 'If you forgot to log something, add it now. If you haven’t eaten much, please have something.' : met ? '' : 'One day over doesn’t undo anything. You tracked it honestly, and that’s the habit that works.'));
  if (met) { party('Calorie goal met', `${fmt(st.left)} to spare. Lovely day.`, true, 'dish'); }
}

/* ---------- the plate ---------- */
/* Spots for 1 to 9 foods, as [x, y] in plate radii; size shrinks as the plate fills. */
const ring = (n, rad, turn = 0) => Array.from({ length: n }, (_, i) => { const a = turn + i / n * 2 * Math.PI; return [Math.cos(a) * rad, Math.sin(a) * rad]; });
const SPOTS = [, [[0, 0]], ring(2, .4, .3 + Math.PI), ring(3, .46, -Math.PI / 2), ring(4, .52, -2.2), ring(5, .56, -Math.PI / 2), ...[5, 6, 7, 8].map(n => [...ring(n, .64, -Math.PI / 2), [0, 0]])];
const SIZE = [, 1.2, .92, .84, .76, .7, .64, .62, .57, .53];
let plated = new Set();                               // items already shown, so only new ones drop in
function plateOf(items, cls = '') {
  const L = items.slice(-9), n = L.length;
  return `<span class="food ${cls}" aria-hidden="true">${L.map((it, i) => {
    const [x, y] = SPOTS[n][i], k = nut(it)[0], z = SIZE[n] * (n > 1 ? Math.min(1.14, .84 + k / 1300) : 1) * 50, isNew = !cls && !plated.has(it.id);
    return `<i class="${isNew ? 'drop' : ''}" style="left:${50 + x * 50 - z / 2}%;top:${50 + y * 50 - z / 2}%;width:${z}%;--d:${i * 70}ms;--r:${(i * 37 % 25) - 12}deg">${art(artOf(it.f.n))}</i>`;
  }).join('')}</span>`;
}
function bump(el) { if (el && el.animate && !calm.matches) el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22) rotate(-6deg)' }, { transform: 'scale(.94) rotate(3deg)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' }); }
function countTo(el, from, to) {
  if (!el || calm.matches || document.hidden || Math.abs(from - to) < 1) return;
  const t0 = performance.now(), f = now => { if (!el.isConnected) return; const p = Math.min(1, (now - t0) / 650); el.textContent = fmt(from + (to - from) * (1 - (1 - p) ** 3)); if (p < 1) requestAnimationFrame(f); };
  el.textContent = fmt(from); requestAnimationFrame(f);
}

/* ---------- stickers ---------- all worked out from the log, nothing extra is stored */
function stickers() {
  const ks = Object.keys(S.days), won = w => ks.filter(k => S.days[k].won[w]).length, logged = ks.filter(k => S.days[k].food.length).length;
  return [['dish', 'Balanced day', 'Finish a day within your calorie goal', ks.filter(k => (k < today() || S.days[k].wrap) && kcalMet(stat(k))).length],
    ['egg', 'Protein power', 'Reach your protein goal', won('protein')], ['broccoli', 'Fiber hero', 'Reach your fiber goal', won('fiber')],
    ['shoe', 'On the move', 'Reach your weekly exercise goal', won('ex')], ['star', 'Seven logged', 'Log food on any 7 days', Math.floor(logged / 7)],
    ['scale', 'Milestone', 'Move 5 lb toward your goal weight', (S.goals.wMile || 0) + (S.goals.wWon ? 1 : 0)]];
}
const stickerCard = () => { const L = stickers(), got = L.filter(x => x[3]).length; return `<section class="card"><div class="row"><h2 class="grow">Stickers</h2><span class="mute num">${got} of ${L.length} earned</span></div><ul class="stick">${L.map(([a, n, how, c], i) => `<li class="${c ? 'got' : ''}" style="--r:${[-5, 3, -2, 4, -3, 5][i]}deg"><span class="st">${art(a)}${c > 1 ? `<b class="num">×${c}</b>` : ''}</span><strong>${n}</strong><small>${c ? 'Earned' : a === 'scale' && S.profile.unit === 'kg' ? 'Move 2 kg toward your goal weight' : how}</small></li>`).join('')}</ul></section>`; };

/* ---------- pages ---------- */
const RIM = 2 * Math.PI * 93;
const SLOT_ART = ['pancakes', 'sandwich', 'pasta', 'strawberry', 'cocktail'], TINT = ['sun', 'leaf', 'coral', 'berry', 'rose'];
const headCard = (tint, pic, title, val, btn) => `<div class="strip ${tint}">${art(pic)}<h2 class="grow">${title}</h2>${val ? `<span class="num val">${val}</span>` : ''}${btn}</div>`;
const plusBtn = (a, label) => `<button class="ico add" data-a="${a}" aria-label="${label}">${ICON.plus}</button>`;
const mini = (st, wk) => { const p = st.any ? Math.min(1, st.n[0] / st.budget) : 0, c = 2 * Math.PI * 13, over = st.left < -.5; return `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" fill="var(--card)" stroke="var(--line)" stroke-width="4"/>${p ? `<circle cx="16" cy="16" r="13" fill="none" stroke="var(--${over ? 'tomato' : 'cobalt'})" stroke-width="4" stroke-dasharray="${p * c} ${c}" transform="rotate(-90 16 16)"/>` : ''}${over ? '<path d="M16 11v6M16 20.6v.1" stroke="var(--tomato)" stroke-width="2.6" stroke-linecap="round"/>' : wk && st.any && enough(st) ? '<path d="M11.5 16.4l3 3 6-6.6" fill="none" stroke="var(--cobalt)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' : ''}</svg>`; };
const meter = (label, v, goal, unit, c, max, pic) => `<div class="meter" style="--c:var(--${c})"><div class="row sp"><span class="row">${pic ? art(pic) : '<i class="dot"></i>'}${label}</span><span class="num">${r1(v) >= 100 ? fmt(v) : r1(v)}${goal ? ` / ${fmt(goal)}` : ''} ${unit}${goal ? max ? v > goal + .05 ? ' <span class="warn">over</span>' : '' : v >= goal ? ' <span class="tick">✓ met</span>' : '' : ''}</span></div>${goal ? `<div class="bar"><i style="width:${Math.min(100, v / goal * 100)}%"></i></div>` : ''}</div>`;
let was = [0, 0], wasLeft = null;
function pageToday() {
  const st = stat(cur), d = peek(cur), g = S.goals, w = weekStat(cur), over = st.left < -.5, wk = weekOf(cur), t = today();
  const hr = new Date().getHours(), hi = (hr < 4 ? 'Hello' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening') + (S.profile.name ? ', ' + S.profile.name : '');
  const slot = i => { const L = d.food.filter(x => x.s === i), k = sum(L)[0];
    return `<section class="card slot">${headCard(TINT[i], SLOT_ART[i], SLOTS[i], L.length ? `${fmt(k)} cal` : '', i === 4 ? plusBtn('drink', 'Add a drink') : `<button class="ico add" data-a="add" data-v="${i}" aria-label="Add to ${SLOTS[i]}">${ICON.plus}</button>`)}${L.length ? `<ul class="list">${L.map(it => `<li><button class="item" data-a="item" data-v="${it.id}">${art(artOf(it.f.n))}<span>${esc(it.f.n)}<small>${esc(qtyText(it))}</small></span><b>${kcalOf(it)}</b></button></li>`).join('')}</ul>${i < 4 ? `<button class="link" data-a="keep" data-v="${i}">Save as a meal</button>` : ''}` : ''}</section>`; };
  const eats = d.food.filter(x => x.s !== 4), sips = d.food.filter(x => x.s === 4).slice(-3), ask = ['What’s for breakfast?', 'What’s for lunch?', 'What’s for dinner?', 'Snack time?'][nowSlot()];
  return `<header class="band"><div class="row sp"><h1>${cur === t ? esc(hi) : dayName(cur)}</h1><div class="row" style="gap:0"><button class="ico" data-a="go" data-v="${shift(cur, -7)}" aria-label="Previous week">${ICON.prev}</button>${wk[6] < t ? `<button class="ico" data-a="go" data-v="${shift(cur, 7) > t ? t : shift(cur, 7)}" aria-label="Next week">${ICON.next}</button>` : ''}</div></div>
  <div class="week">${wk.map(k => { const s = stat(k); return `<button class="day" data-a="go" data-v="${k}" ${k > t ? 'disabled' : ''} ${k === cur ? 'aria-current="date"' : ''} aria-label="${say(k)}${s.any ? `, ${fmt(s.n[0])} calories${s.left < 0 ? ', over goal' : ''}` : ''}">${mini(s, k < t)}${say(k, { weekday: 'short' })}</button>`; }).join('')}</div></header>
  <div class="two"><div class="side"><section class="card hero ${over ? 'over' : ''}">
    <div class="table cloth"><button class="plate" data-a="plate" aria-label="Your plate: ${d.food.length} item${d.food.length === 1 ? '' : 's'}. Add food"><svg viewBox="0 0 210 210" aria-hidden="true"><circle cx="105" cy="110" r="103" fill="var(--shade)"/><circle cx="105" cy="105" r="103" fill="var(--china)"/><circle cx="105" cy="105" r="93" fill="none" stroke="var(--rim)" stroke-width="13"/>
      <circle class="arc" id="a1" cx="105" cy="105" r="93" fill="none" stroke="var(--cobalt)" stroke-width="13" transform="rotate(-90 105 105)" stroke-dasharray="${was[0]} 999"/><circle class="arc" id="a2" cx="105" cy="105" r="93" fill="none" stroke="var(--tomato)" stroke-width="13" transform="rotate(-90 105 105)" stroke-dasharray="${was[1]} 999"/>
      <circle cx="105" cy="105" r="80" fill="var(--china)" stroke="var(--rim)" stroke-width="1.500"/><path d="M42 78c8-20 22-32 40-38" fill="none" stroke="var(--rim)" stroke-width="3" stroke-linecap="round"/></svg>
      ${eats.length ? plateOf(eats) : `<span class="ask">${cur === t ? ask : 'Nothing logged'}<small>Tap to add food</small></span>`}</button>
      <svg class="fork" viewBox="0 0 30 150" aria-hidden="true"><path d="M4 4v34q0 10 7 12v88q0 8 4 8t4-8V50q7-2 7-12V4h-4v30h-5V4h-4v30H8V4Z"/></svg>
      ${sips.length ? `<span class="sips" aria-hidden="true">${sips.map(x => art(artOf(x.f.n), plated.has(x.id) ? '' : 'drop')).join('')}</span>` : '<svg class="knife" viewBox="0 0 24 150" aria-hidden="true"><path d="M5 4q17 20 14 64h-6v70q0 8-4 8t-4-8Z"/></svg>'}</div>
    <div class="tell"><span class="big num" id="big">${fmt(Math.abs(st.left))}</span><span>${over ? `calories over ${cur === t ? 'today’s' : 'that day’s'} goal` : 'calories left'}</span></div>
    ${over ? '<p class="mute" style="text-align:center">One day doesn’t decide anything.</p>' : ''}
    <div class="eq num"><span><b>${fmt(st.goal)}</b>goal</span><span><b>${fmt(st.n[0])}</b>eaten</span><span><b>${fmt(st.burn)}</b>burned${S.exBack ? '' : ' (not added)'}</span></div>
    ${meter('Protein', st.n[1], g.protein, 'g', 'cobalt', 0, 'egg')}${meter('Fiber', st.n[4], g.fiber, 'g', 'pea', 0, 'broccoli')}
    <p class="mute num" style="margin-top:12px">Carbs ${fmt(st.n[2])} g · Fat ${fmt(st.n[3])} g · Sugar ${fmt(st.n[5])} g · Sodium ${fmt(st.n[6])} mg</p>
    ${g.ex || g.drinks ? `<h3 style="margin-top:20px">This week</h3>` : ''}${meter('Exercise', w.mins, g.ex, 'min', 'butter', 0, 'shoe')}${meter('Alcohol', w.drinks, g.drinks, 'drinks', 'plum', 1, 'cocktail')}
    ${d.food.length ? `<button class="btn main wide" data-a="wrap">Wrap up the day</button>` : ''}
  </section></div><div>${[0, 1, 2, 3, 4].map(slot).join('')}
    <section class="card slot">${headCard('amber', 'shoe', 'Exercise', d.ex.length ? `${fmt(st.burn)} cal` : '', plusBtn('move', 'Add exercise'))}${d.ex.length ? `<ul class="list">${d.ex.map(x => `<li><button class="item" data-a="moved" data-v="${x.id}">${art(moveArt(x.n))}<span>${esc(x.n)}<small>${fmt(x.m)} min</small></span><b>${fmt(x.k)}</b></button></li>`).join('')}</ul>` : ''}</section>
    <section class="card slot">${headCard('mint', 'scale', 'Weight', S.weights[cur] ? `${showW(S.weights[cur])} ${S.profile.unit}` : '', plusBtn('weigh', 'Log weight'))}</section>
  </div></div>`;
}
const band = t => `<header class="band slim"><h1>${t}</h1></header>`;
function pageMeals() {
  return `${band('Meals and foods')}<section class="card"><div class="row"><h2 class="grow">Saved meals</h2><button class="btn" data-a="newmeal">New meal</button></div>
  ${S.meals.length ? `<ul class="list">${S.meals.map(m => `<li><button class="item" data-a="editmeal" data-v="${m.id}">${plateOf(m.items, 'tiny')}<span>${esc(m.name)}<small>${esc(m.items.map(i => i.f.n.split(',')[0]).join(', '))}</small></span><b>${fmt(sum(m.items)[0])} cal</b></button><button class="btn main" style="margin-left:12px;padding:0 14px" data-a="eatmeal" data-v="${m.id}" aria-label="Add ${esc(m.name)} to ${dayName(cur)}">Add</button></li>`).join('')}</ul><p class="mute" style="margin-top:8px">Add puts the whole meal on ${cur === today() ? 'today' : dayName(cur)}.</p>` : '<p class="empty">Save the breakfast or snack you have all the time, then add it with one tap. You can also save one from anything you’ve logged on Today.</p>'}</section>
  <section class="card"><div class="row"><h2 class="grow">My foods</h2><button class="btn" data-a="newfood">New food</button></div>
  ${S.lib.length ? `<ul class="list">${S.lib.map(f => `<li><button class="item" data-a="editfood" data-v="${f.id}">${art(artOf(f.n))}<span>${esc(f.n)}<small>${esc(f.p[0][0])}</small></span><b>${kcalOf({ f, pi: 0, q: 1 })} cal</b></button></li>`).join('')}</ul>` : '<p class="empty">Foods you create from a label show up here and come first in search.</p>'}</section>
  <p class="mute" style="margin-top:14px">${DB.length ? fmt(DB.length) + ' foods in the library, from USDA FoodData Central, Starbucks and Dunkin’.' : ''}</p>`;
}
let span = 14, wspan = 90;
const seg = (act, opts, v) => `<div class="seg" style="margin-top:10px">${opts.map(([x, l]) => `<button data-a="${act}" data-v="${x}" aria-pressed="${x === v}">${l}</button>`).join('')}</div>`;
function pageProgress() {
  const t = today(), ks = Array.from({ length: span }, (_, i) => shift(t, i - span + 1)), st = ks.map(stat), logged = st.filter(s => s.any), top = Math.max(S.goals.kcal * 1.15, ...st.map(s => s.n[0])) || 1;
  const avg = logged.length ? logged.reduce((a, s) => a + s.n[0], 0) / logged.length : 0, on = st.filter(kcalMet).length, w = weekStat(t);
  const u = S.profile.unit, all = wKeys(), from = shift(t, -wspan), wk = all.filter(k => k >= from);
  return `${band('Progress')}${stickerCard()}<section class="card"><div class="row"><h2 class="grow">Calories</h2></div>${seg('span', [[7, '7 days'], [14, '2 weeks'], [30, '30 days']], span)}
    ${logged.length ? `<p class="mute num" id="kread" aria-live="polite" style="margin-top:12px">Average ${fmt(avg)} a day. On goal ${on} of ${logged.length} logged day${logged.length === 1 ? '' : 's'}.</p>
    <div class="bars">${st.map((s, i) => `<button data-read="${say(ks[i])}: ${s.any ? `${fmt(s.n[0])} calories, ${fmt(Math.abs(s.left))} ${s.left < 0 ? 'over' : 'under'}` : 'nothing logged'}" aria-label="${say(ks[i])}, ${fmt(s.n[0])} calories"><i class="${s.left < -.5 ? 'o' : ''}" style="height:${s.n[0] / top * 100}%"></i></button>`).join('')}<div class="goal" style="bottom:${S.goals.kcal / top * 100}%"><span>goal</span></div></div>
    <div class="axis">${ks.map((k, i) => `<span>${span === 7 ? say(k, { weekday: 'short' }) : span === 14 ? toDate(k).getDate() : i % 5 === 4 ? toDate(k).getDate() : ''}</span>`).join('')}</div>
    <p class="mute row" style="margin-top:10px;gap:6px"><i class="dot" style="--c:var(--cobalt)"></i>within goal<i class="dot" style="--c:var(--tomato);margin-left:10px"></i>over goal</p>
    <details><summary>Show as a table</summary><table class="num"><tr><th>Day</th><th>Calories</th><th>Protein</th><th>Vs goal</th></tr>${ks.map((k, i) => st[i].any ? `<tr><td>${say(k)}</td><td>${fmt(st[i].n[0])}</td><td>${fmt(st[i].n[1])} g</td><td>${fmt(Math.abs(st[i].left))} ${st[i].left < 0 ? 'over' : 'under'}</td></tr>` : '').reverse().join('')}</table></details>` : '<p class="empty">Log a day of food and it shows up here.</p>'}</section>
  <section class="card"><div class="row"><h2 class="grow">Weight</h2><button class="btn" data-a="weigh">Log weight</button></div>
    ${all.length ? seg('wspan', [[30, '30 days'], [90, '3 months'], [365, '1 year'], [9999, 'All']], wspan) + `<p class="mute num" id="wread" aria-live="polite" style="margin-top:12px">${wk.length ? `Now ${showW(S.weights[all[all.length - 1]])} ${u}. ${wk.length > 1 ? change(S.weights[wk[wk.length - 1]] - S.weights[wk[0]]) + ' since ' + say(wk[0], { month: 'short', day: 'numeric' }) + '.' : ''}` : 'No entries in this range.'}</p>${wk.length > 1 ? '<svg class="chart" id="wchart" role="img" aria-label="Weight over time"></svg>' : wk.length ? '<p class="empty">Log a second weight to see the line.</p>' : ''}` : '<p class="empty">No weights yet. Same time of day each time gives the steadiest line.</p>'}
    ${S.goals.weight && all.length ? `<p class="mute num">Goal ${showW(S.goals.weight)} ${u}, ${S.goals.wWon ? 'reached' : showW(Math.abs(lastW() - S.goals.weight)) + ' ' + u + ' to go'}.</p>` : ''}</section>
  <section class="card"><h2>This week</h2>${meter('Exercise', w.mins, S.goals.ex, 'min', 'butter', 0, 'shoe')}${meter('Alcohol', w.drinks, S.goals.drinks, 'drinks', 'plum', 1, 'cocktail')}</section>`;
}
const change = lb => Math.abs(lb) < .05 ? 'No change' : `${lb < 0 ? 'Down' : 'Up'} ${showW(Math.abs(lb))} ${S.profile.unit}`;
function drawWeight() {
  const el = $('#wchart'); if (!el) return;
  const ks = wKeys().filter(k => k >= shift(today(), -wspan)), v = ks.map(k => showW(S.weights[k])), g = S.goals.weight ? showW(S.goals.weight) : 0;
  const W = el.clientWidth, H = 190, L = 38, R = 12, T = 12, B = 24, xs = ks.map(k => +toDate(k)), near = g && Math.abs(g - v[v.length - 1]) < 60;
  let lo = Math.min(...v, ...(near ? [g] : [])), hi = Math.max(...v, ...(near ? [g] : [])); const pad = Math.max(1, (hi - lo) * .12); lo -= pad; hi += pad;
  const X = t => L + (t - xs[0]) / (xs[xs.length - 1] - xs[0]) * (W - L - R), Y = n => T + (hi - n) / (hi - lo) * (H - T - B);
  const raw = (hi - lo) / 3, stp = [1, 2, 5, 10, 20, 50, 100].find(s => s >= raw) || 200, ticks = []; for (let n = Math.ceil(lo / stp) * stp; n <= hi; n += stp) ticks.push(n);
  const pts = xs.map((x, i) => [X(x), Y(v[i])]), end = pts[pts.length - 1];
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = ticks.map(n => `<line x1="${L}" x2="${W - R}" y1="${Y(n)}" y2="${Y(n)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(n) + 4}" text-anchor="end">${n}</text>`).join('') + (near ? `<line x1="${L}" x2="${W - R}" y1="${Y(g)}" y2="${Y(g)}" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="4 4"/><text x="${L + 4}" y="${Y(g) - 5}">goal</text>` : '')
    + `<text x="${L}" y="${H - 5}">${say(ks[0], { month: 'short', day: 'numeric' })}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${say(ks[ks.length - 1], { month: 'short', day: 'numeric' })}</text>
    <line id="cx" y1="${T}" y2="${H - B}" stroke="var(--mute)" visibility="hidden"/><path d="M${pts.map(p => p.join(' ')).join('L')}" fill="none" stroke="var(--cobalt)" stroke-width="2" stroke-linejoin="round"/><circle id="cd" cx="${end[0]}" cy="${end[1]}" r="5" fill="var(--cobalt)" stroke="var(--card)" stroke-width="2"/>`;
  const read = $('#wread'), rest = read.textContent;
  el.onpointermove = el.onpointerdown = e => { const x = e.clientX - el.getBoundingClientRect().left; let b = 0; pts.forEach((p, i) => { if (Math.abs(p[0] - x) < Math.abs(pts[b][0] - x)) b = i; }); read.textContent = `${say(ks[b])}: ${v[b]} ${S.profile.unit}`; const c = $('#cx'), d = $('#cd'); c.setAttribute('x1', pts[b][0]); c.setAttribute('x2', pts[b][0]); c.setAttribute('visibility', 'visible'); d.setAttribute('cx', pts[b][0]); d.setAttribute('cy', pts[b][1]); };
  el.onpointerleave = () => { read.textContent = rest; $('#cx').setAttribute('visibility', 'hidden'); $('#cd').setAttribute('cx', end[0]); $('#cd').setAttribute('cy', end[1]); };
}
function goalFields() {
  const g = S.goals, u = S.profile.unit;
  return `<label class="f">Calories a day<input name="kcal" inputmode="numeric" value="${g.kcal}"></label><button type="button" class="link" data-a="calc">Help me pick a number</button>
    <div class="g2"><label class="f">Protein <small>g a day</small><input name="protein" inputmode="numeric" value="${g.protein || ''}"></label><label class="f">Fiber <small>g a day</small><input name="fiber" inputmode="numeric" value="${g.fiber || ''}"></label>
    <label class="f">Exercise <small>min a week</small><input name="ex" inputmode="numeric" value="${g.ex || ''}"></label><label class="f">Drinks, at most <small>a week</small><input name="drinks" inputmode="decimal" value="${g.drinks || ''}"></label>
    <label class="f">Goal weight <small>${u}</small><input name="weight" inputmode="decimal" value="${g.weight ? showW(g.weight) : ''}"></label></div><p class="mute" style="margin-top:8px">Leave any goal blank to skip it.</p>`;
}
function readGoals(f) {
  const g = S.goals, k = num(f.kcal.value); if (k < 500 || k > 10000) { toast('Enter a daily calorie goal, such as 1800.'); return false; }
  const was = g.weight; Object.assign(g, { kcal: Math.round(k), protein: num(f.protein.value), fiber: num(f.fiber.value), ex: num(f.ex.value), drinks: num(f.drinks.value) });
  const w = f.weight.value.trim() ? readW(f.weight.value) : 0;
  if (Math.abs(w - was) > .12) { g.weight = w; g.wStart = lastW(); g.wWon = 0; g.wMile = 0; }
  save(); return true;
}
function pageGoals() {
  return `${band('Goals and settings')}<div class="two" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))"><section class="card"><form id="gform">${goalFields()}<button class="btn main wide">Save goals</button></form></section>
  <div><section class="card"><h2>Settings</h2><label class="f">Your name<input id="pname" maxlength="30" value="${esc(S.profile.name)}"></label><label class="f">Weight unit<select id="punit"><option value="lb">Pounds</option><option value="kg" ${S.profile.unit === 'kg' ? 'selected' : ''}>Kilograms</option></select></label>
    <label class="row" style="margin-top:18px"><input type="checkbox" id="exb" ${S.exBack ? 'checked' : ''}><span>Add calories burned to the day’s goal</span></label></section>
  <section class="card"><h2>Backup</h2><p class="mute" style="margin-top:6px">Your log lives only in this browser on this device. Save a copy now and then, or to move to a new phone.</p><div class="row" style="margin-top:12px;flex-wrap:wrap"><button class="btn" data-a="export">Save a copy</button><label class="btn" style="cursor:pointer">Restore a copy<input type="file" id="imp" accept=".json,application/json" hidden></label></div></section></div></div>
  <footer><p class="mute">Food data: USDA FoodData Central, starbucks.com (December 2026) and Dunkin’s nutrition guide (March 2026). Not affiliated with either shop. Estimates, not medical advice.</p><p style="margin-top:8px"><a href="https://stilotto.github.io/">More games from Stilotto</a></p></footer>`;
}
/* Mifflin-St Jeor resting burn x activity, less the chosen pace */
function calcView(done) {
  return () => {
    const c = S.profile.calc || {}, u = S.profile.unit;
    box.innerHTML = head('Pick a calorie goal') + `<form><div class="g2"><label class="f">Age<input name="age" inputmode="numeric" required value="${c.age || ''}"></label><label class="f">Weight <small>${u}</small><input name="w" inputmode="decimal" required value="${lastW() ? showW(lastW()) : ''}"></label>
      <label class="f">Height <small>feet</small><input name="ft" inputmode="numeric" required value="${c.ft || ''}"></label><label class="f">and inches<input name="inch" inputmode="decimal" value="${c.inch || ''}"></label></div>
      <label class="f">Formula<select name="sex"><option value="-161">Women’s</option><option value="5" ${c.sex === 5 ? 'selected' : ''}>Men’s</option></select></label>
      <label class="f">A normal day, before exercise<select name="act"><option value="1.2">Mostly sitting</option><option value="1.375">On my feet some of the day</option><option value="1.55">On my feet most of the day</option></select></label>
      <label class="f">I want to<select name="pace"><option value="0">Stay at my weight</option><option value="250">Lose about ½ lb a week</option><option value="500">Lose about 1 lb a week</option></select></label>
      <button class="btn main wide">Work it out</button></form><div id="out" aria-live="polite"></div>`;
    const f = $('form', box); if (c.act) f.act.value = c.act; if (c.pace !== undefined) f.pace.value = c.pace; let val = 0;
    f.onsubmit = e => {
      e.preventDefault(); const age = num(f.age.value), lb = readW(f.w.value), cm = (num(f.ft.value) * 12 + num(f.inch.value)) * 2.54;
      if (age < 18) return $('#out', box).innerHTML = '<p class="err">This estimate is for adults 18 and over. A doctor can suggest a number for younger people.</p>';
      if (lb < 60 || cm < 100 || cm > 240 || age > 110) return $('#out', box).innerHTML = '<p class="err">Check the weight and height.</p>';
      const keep = (10 * lb / KG + 6.25 * cm - 5 * age + +f.sex.value) * +f.act.value, want = keep - f.pace.value, floor = +f.sex.value === 5 ? 1500 : 1200;
      val = Math.round(Math.max(want, floor) / 10) * 10; S.profile.calc = { age, ft: num(f.ft.value), inch: num(f.inch.value), sex: +f.sex.value, act: f.act.value, pace: f.pace.value }; if (!lastW()) S.weights[today()] = lb; save();
      $('#out', box).innerHTML = `<div class="tot" style="grid-template-columns:1fr"><span><b>${fmt(val)}</b>calories a day</span></div><p class="mute" style="margin-top:8px">${want < floor ? `Held at ${fmt(floor)}, which is about as low as is sensible without a doctor’s advice.` : `About ${fmt(keep)} would keep your weight steady.`}</p><button class="btn main wide" id="use">Use ${fmt(val)}</button>`; $('#use', box).scrollIntoView({ block: 'end' });
    };
    box.onclick = e => { if (e.target.id === 'use') { S.goals.kcal = val; save(); done(); } };
  };
}
function welcome() {
  const given = (new URLSearchParams(location.search).get('name') || '').slice(0, 30);
  if (given && !S.profile.name) S.profile.name = given;
  box.innerHTML = head(S.profile.name ? `Hi, ${S.profile.name}` : 'Welcome to Daily Plate') + `<p>Set your goals here. You can change them whenever you like.</p><form><label class="f">Your name<input name="nm" maxlength="30" value="${esc(S.profile.name)}"></label>${goalFields()}<button class="btn main wide">Start tracking</button></form>`;
  $('form', box).onsubmit = e => { e.preventDefault(); S.profile.name = e.target.nm.value.trim(); if (!readGoals(e.target)) return; S.ready = true; save(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); dlg.close(); toast('All set. Tap + to add your first food.'); };
  box.onclick = null;
}

/* ---------- render and actions ---------- */
function render() {
  const pages = { today: pageToday, meals: pageMeals, progress: pageProgress, goals: pageGoals };
  $('#app').innerHTML = pages[tab]();
  document.querySelectorAll('.tabs [data-v]').forEach(b => b.dataset.v === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (tab === 'today') { const st = stat(cur), a = Math.min(1, st.n[0] / st.budget) * RIM, o = st.left < -.5 ? Math.min(1, -st.left / st.budget) * RIM : 0; was = [a, o]; if (wasLeft !== null) countTo($('#big'), Math.abs(wasLeft), Math.abs(st.left)); wasLeft = st.left; if (!dlg.open) peek(cur).food.forEach(x => plated.add(x.id)); $('#a1').getBoundingClientRect(); $('#a1').style.strokeDasharray = `${a} 999`; $('#a2').style.strokeDasharray = `${o} 999`; }
  if (tab === 'progress') drawWeight();
  if (tab === 'goals') {
    $('#gform').onsubmit = e => { e.preventDefault(); if (readGoals(e.target)) { toast(S.goals.kcal < 1200 ? 'Saved. Under 1,200 a day is best done with a doctor’s guidance.' : 'Goals saved'); render(); } };
    $('#pname').onchange = e => { S.profile.name = e.target.value.trim(); save(); };
    $('#punit').onchange = e => { S.profile.unit = e.target.value; save(); render(); };
    $('#exb').onchange = e => { S.exBack = e.target.checked; save(); };
    $('#imp').onchange = async e => {
      const file = e.target.files[0]; if (!file) return; const old = S;
      try { const o = JSON.parse(await file.text()); if (o.app !== 'daily-plate' || !o.data || !o.data.days) throw 0; S = merge(o.data); save(); render(); toast('Copy restored', () => { S = old; }); } catch (x) { S = old; toast('That file isn’t a Daily Plate copy.'); }
    };
  }
}
const ACT = {
  tab: v => { tab = v; if (v === 'today') cur = today(); render(); scrollTo(0, 0); },
  go: v => { cur = v > today() ? today() : v; render(); },
  add: v => open(addView({ s: v === undefined ? nowSlot() : +v })),
  drink: () => open(drinkView), move: () => open(moveView()), weigh: () => open(weightView), wrap,
  plate: () => ACT.add(),
  moved: v => open(moveView(day(cur).ex.find(x => x.id === v))),
  item: v => { const k = cur, it = day(k).food.find(x => x.id === v); open(foodView({ s: it.s }, it, { save: x => { Object.assign(it, x); checkGoals(k); }, remove: () => { const L = day(k).food, i = L.indexOf(it); L.splice(i, 1); save(); toast(`Removed ${it.f.n}`, () => day(k).food.splice(i, 0, it)); } })); },
  keep: v => open(mealView({ id: uid(), name: '', s: +v, items: peek(cur).food.filter(x => x.s === +v).map(({ f, pi, q }) => ({ f, pi, q })) }, true)),
  newmeal: () => open(mealView({ id: uid(), name: '', items: [] }, true)),
  editmeal: v => open(mealView(S.meals.find(m => m.id === v))),
  eatmeal: v => { const m = S.meals.find(x => x.id === v); logItems(m.items, m.s ?? nowSlot(), m.name); },
  newfood: () => open(newFood('', null, () => dlg.close())),
  editfood: v => open(newFood('', S.lib.find(f => f.id === v), () => dlg.close())),
  span: v => { span = +v; render(); }, wspan: v => { wspan = +v; render(); },
  calc: () => { if (dlg.open) { const n = $('[name=nm]', box); if (n) S.profile.name = n.value.trim(); push(calcView(pop)); } else open(calcView(() => dlg.close())); },
  export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'daily-plate', data: S })], { type: 'application/json' })); a.download = `daily-plate-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
  close: () => dlg.close(), pop
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) ACT[b.dataset.a](b.dataset.v); });
const showRead = e => { const b = e.target.closest && e.target.closest('[data-read]'), r = $('#kread'); if (b && r) r.textContent = b.dataset.read; };
document.addEventListener('pointerover', showRead); document.addEventListener('focusin', showRead); document.addEventListener('click', showRead);
document.addEventListener('foods', () => { if (tab === 'meals' && !dlg.open) render(); });
addEventListener('resize', () => { if (tab === 'progress') drawWeight(); });
/* reopened on a new day, or changed in another tab */
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (today() !== lastDay) { if (cur === lastDay) cur = today(); lastDay = today(); if (!dlg.open) { render(); if (S.ready) catchUp(); } } });
addEventListener('storage', e => { if (e.key === KEY && e.newValue) { S = merge(JSON.parse(e.newValue)); if (!dlg.open) render(); } });

render();
if (S.ready) catchUp(); else open(welcome);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
