/* Nutrition label scanner. Runs on the device: the photo is never uploaded or stored.
   parseLabel(text) turns recognized text into numbers; scanLabel(file, progress) reads a photo. */
'use strict';
const LABEL = {                                       // field index in v: [how it is printed, daily values used for the % column]
  1: [/pro[tl]e[il1]n/i, [50]], 2: [/(?:total\s*)?carb(?:ohydrates?|ohydr\w*|\.|s\b)?|total\s*c\w{2,3}ohydr\w*/i, [275, 300]], 3: [/[tj]?otal\s*fat|\bfat[, ]+total/i, [78, 65]],
  4: [/(?:dietary\s*)?fib(?:er|re)|dietary\s*f\w+/i, [28, 25]], 5: [/(?:total\s*)?sugars?/i, [0]], 6: [/sod[il1]um/i, [2300, 2400]]
};
const tidy = s => { s = s.replace(/[^\w\s/.,'%-]/g, '').replace(/^\D+(?=\d)/, '').replace(/(\d)\s*[oO0]{1,2}[zZ]\b/g, '$1 oz').trim().slice(0, 40).toLowerCase(); return /[a-z]{2}/.test(s) ? s : ''; };
function parseLabel(text) {
  const lines = text.replace(/[|\[\]{}]/g, ' ').replace(/[“”"]/g, '').split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const fix = s => s.replace(/(\d),(\d{3})\b/g, '$1$2').replace(/(^|[\s(<])[Oo](?=\s?(m?[gq9]\b|%))/g, '$10').replace(/(^|\s)[Il](?=\s?m?g\b)/g, '$11').replace(/(\d),(\d)/g, '$1.$2').replace(/(\d)[oO]\b/g, '$10').replace(/(\d)[sS](?=\s?m?g)/g, '$15');
  const skip = /per gram|less than|a day|2,?000|calorie diet/i;
  const C = {};
  for (const i in LABEL) {
    const [re, dvs] = LABEL[i];
    for (let k = 0; k < lines.length && !C[i]; k++) {
      const l = lines[k], at = l.match(re); if (!at || skip.test(l) || (i === '5' && /added|alcohol|includ/i.test(l))) continue;
      let rest = fix(l.slice(at.index + at[0].length)); if (!/\d/.test(rest) && /^[<\d]/.test(lines[k + 1] || '')) rest = fix(lines[k + 1]);
      const m = rest.match(/(<|less)?\D{0,12}?(\d*\.?\d+)\s*(m[gq9]|g|q)?/i); if (!m || rest[m.index + m[0].length] === '%') continue;
      const raw = m[2], after = rest.slice(m.index + m[0].length), dv = (after.match(/(\d{1,3})\s*%/) || [])[1], c = [];
      const unit = m[3] || '';
      if (unit) c.push([+raw, 0]);
      else {                                          // a "g" is easily read as a 9: "3g" comes out as "39"
        if (raw.length > 1 && /9$/.test(raw)) c.push([+raw.slice(0, -1), .2]);
        c.push([+raw, i === '6' ? .1 : .5]);
        if (raw.length > 1 && /[0-8]$/.test(raw) && i !== '6') c.push([+raw.slice(0, -1), .9]);
      }
      if (unit && raw.length > 1 && /9$/.test(raw)) c.push([+raw.slice(0, -1), .9]);
      if (unit && raw.length > 1 && !raw.includes('.')) c.push([+raw / 10, 1.2]);    // a lost decimal point: "2.5g" as "25g"
      C[i] = c.filter(x => x[0] <= (i === '6' ? 9999 : 400)).map(([v, cost]) => {
        if (dv !== undefined && dvs[0]) cost += Math.min(2, Math.min(...dvs.map(d => Math.max(0, Math.abs(v / d * 100 - dv) - 1.2))) / 4);
        return [v, cost];
      });
      if (!C[i].length) delete C[i];
    }
  }
  /* calories: the number beside the word, or alone on a neighbouring line because it is printed so large */
  const cal = [];
  lines.forEach((l, k) => {
    const at = l.match(/ca[l1i][o0]r[il1]es|\bkcal\b|\bcalor\w*/i); if (!at || skip.test(l)) return;
    const own = fix(l.slice(at.index + at[0].length)).replace(/from fat.*/i, ''), m = own.match(/^\D{0,6}(\d{1,4})\b(?!\s*%)/);
    if (m) cal.push([+m[1], 0]);
    for (const j of [k + 1, k - 1, k + 2]) { const n = fix(lines[j] || '').match(/^\D{0,3}(\d{1,4})(\s+\d{1,4})?\D{0,3}$/); if (n) cal.push([+n[1], .4]); }
    const b = fix(l.slice(0, at.index)).match(/(\d{1,4})\s*$/); if (b) cal.push([+b[1], .5]);
  });
  const none = [[null, 0]], best = { cost: 1e9 };
  for (const p of C[1] || none) for (const c of C[2] || none) for (const f of C[3] || none) for (const k of cal.length ? cal : none) {
    let cost = p[1] + c[1] + f[1] + k[1];
    if (p[0] !== null && c[0] !== null && f[0] !== null && k[0] !== null) {
      const est = 4 * p[0] + 4 * c[0] + 9 * f[0], room = Math.max(12, k[0] * .1), low = C[4] ? C[4][0][0] * 4 : 0;
      cost += Math.min(4, Math.max(0, k[0] - est - room, est - k[0] - room - low) / room);
    }
    if (cost < best.cost) Object.assign(best, { cost, v: [k[0], p[0], c[0], f[0]] });
  }
  const v = [...best.v];
  for (const i of [4, 5, 6]) v[i] = C[i] ? C[i].filter(x => i === 6 || v[2] === null || x[0] <= v[2] + 1).sort((a, b) => a[1] - b[1]).map(x => x[0])[0] ?? null : null;
  /* serving size */
  let serving = '', grams = 0;
  const si = lines.findIndex(l => /serv\w*\s*s[il1]ze/i.test(l));
  if (si >= 0) {
    let s = lines[si].replace(/.*?serv\w*\s*s[il1]ze\W*/i, ''); if (!/\d/.test(s) && /\d/.test(lines[si + 1] || '') && !/calor|amount/i.test(lines[si + 1])) s += ' ' + lines[si + 1];
    s = s.replace(/(^|[\s(])[Il](?=[\s/])/g, '$11');
    const m = s.match(/(\d+(?:[.,]\d+)?)\s*(g|q|9|m[l1I]|gr?ams?)\s*[)\].]?\s*$/i) || s.match(/\(\D*(\d+(?:[.,]\d+)?)\s*(g|q|9|m[l1I])?\b/i);
    if (m) { if (/^m/i.test(m[2] || '')) serving = s.replace(/\s*[(\[].*/, '').trim() + `, ${parseFloat(m[1])} ml`; else {                                            // "(14g)" can come out as "(149)": drop the 9 if what is left still holds the protein, carbs and fat
      const n = parseFloat(m[1].replace(',', '.')), full = String(n), cut = +full.slice(0, -1), solid = (v[1] + v[2] + v[3]) * .95;
      grams = !/^g/i.test(m[2] || '') && m[2] !== '9' && full.length > 1 && full.endsWith('9') && cut >= solid ? cut : m[2] === '9' && n < solid ? +(full + '9') : n; if (grams < solid) grams = 0;
    } }
    serving = tidy(serving || s.replace(/\s*[(\[].*/, '').replace(/\s*\d+(\.\d+)?\s*g\W*$/i, ''));
  }
  const got = v.filter(x => x !== null).length, sure = v.slice(0, 4).every(x => x !== null);
  return { v, serving, grams, got, sure, agree: sure && best.cost < 1.6, cost: best.cost + v.filter(x => x === null).length * 2 + (v[0] === null ? 4 : 0) };
}

let ocr;                                              // the recognizer, kept while the app is open
function recognizer(progress) {
  recognizer.tell = progress;
  return ocr || (ocr = (async () => {
    const dir = new URL('vendor/ocr/', document.baseURI).href;
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = dir + 'tesseract.min.js'; s.onload = ok; s.onerror = () => no(Error('load')); document.head.append(s); });
    const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    return Tesseract.createWorker('eng', 1, { workerPath: dir + 'worker.min.js', corePath: dir + `tesseract-core-${simd ? 'simd-' : ''}lstm.wasm.js`, langPath: dir.slice(0, -1), workerBlobURL: false, logger: m => recognizer.tell(m), errorHandler: () => {} });
  })().catch(e => { ocr = null; throw e; }));
}
async function photo(file) {
  const url = URL.createObjectURL(file), im = new Image(); im.src = url;
  try { await im.decode(); } catch (e) { URL.revokeObjectURL(url); throw Error('photo'); }
  return { im, url };
}
/* Gray copy at a size the recognizer reads well. local = judge each spot against its surroundings, which beats shadows and glare. */
function prep(im, size, local) {
  const k = Math.min(3, size / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h), p = d.data, g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = p[i * 4] * .3 + p[i * 4 + 1] * .59 + p[i * 4 + 2] * .11;
  if (local) {
    const W = w + 1, s = new Float64Array(W * (h + 1)), r = Math.round(Math.max(w, h) / 40);
    for (let y = 0; y < h; y++) { let row = 0; for (let i = 0; i < w; i++) { row += g[y * w + i]; s[(y + 1) * W + i + 1] = s[y * W + i + 1] + row; } }
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
      const a = Math.max(0, i - r), b = Math.min(w, i + r), t = Math.max(0, y - r), u = Math.min(h, y + r), m = (s[u * W + b] - s[t * W + b] - s[u * W + a] + s[t * W + a]) / ((b - a) * (u - t));
      const q = Math.max(0, Math.min(255, (g[y * w + i] / m - .62) / .3 * 255)); const o = (y * w + i) * 4; p[o] = p[o + 1] = p[o + 2] = q;
    }
  } else for (let i = 0; i < g.length; i++) p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = g[i];
  x.putImageData(d, 0, 0); return c;
}
/* Reads the photo up to four ways and keeps the reading whose numbers hold together best. */
async function scanLabel(im, progress) {
  let pass = 0; const tries = [[1700, 1, '4'], [1700, 0, '6'], [2300, 1, '6'], [1300, 1, '11']];
  const w = await recognizer(m => progress(m.status === 'recognizing text' ? 'Reading the label' : 'Getting the reader ready (first time only)', m.status === 'recognizing text' ? (pass + m.progress) / tries.length : m.progress));
  let best = null; const all = [];
  for (; pass < tries.length; pass++) {
    const [size, local, mode] = tries[pass];
    await w.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '0' });
    const { data } = await w.recognize(prep(im, size, local), { rotateAuto: true }), r = parseLabel(data.text); all.push(r); r.text = data.text;
    if (!best || r.cost < best.cost) best = r;
    if (best.agree && best.got === 7 && best.serving) break;
  }
  for (const r of all) { best.v = best.v.map((x, i) => x ?? r.v[i]); if (!best.serving && r.serving) { best.serving = r.serving; best.grams = r.grams; } }   // fill gaps from the other readings
  best.got = best.v.filter(x => x !== null).length; best.passes = all.length; return best;
}
