// Turns hand and face points into letters, words and taught signs. No drawing here.
// A hand is an array of 21 [x, y, z] points and a face an array of 468+ points,
// all in the same units: x and y in picture heights, y pointing down.
const Sign = (() => {
  const PAR = [0,0,1,2,3,0,5,6,7,0,9,10,11,0,13,14,15,0,17,18,19];
  const PAIRS = [5,6,8,9,10,12,13,14,16,17,18,20].map(i => [4, i]).concat(
    [[8,12],[12,16],[16,20],[8,5],[12,9],[16,13],[20,17],[8,0],[12,0],[16,0],[20,0],[6,10],[10,14]]);
  const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mid = (...p) => [0, 1].map(k => p.reduce((s, q) => s + q[k], 0) / p.length);
  const palm = h => mid(h[0], h[5], h[9], h[13], h[17]);
  const size = h => Math.max(d2(h[0], h[9]), d2(h[5], h[17]) * 1.3, 1e-4);

  // Same numbers the model was trained on: positions, bone directions, key distances.
  function features(h) {
    const c = palm(h); let s = 1e-6;
    for (const p of h) s = Math.max(s, d2(p, c));
    const q = h.map(p => [(p[0] - c[0]) / s, (p[1] - c[1]) / s]), f = [];
    for (const p of q) f.push(p[0], p[1]);
    for (let i = 1; i < 21; i++) {
      const x = q[i][0] - q[PAR[i]][0], y = q[i][1] - q[PAR[i]][1], n = Math.hypot(x, y) + 1e-3;
      f.push(x / n, y / n);
    }
    for (const [a, b] of PAIRS) f.push(d2(q[a], q[b]));
    return f;
  }
  function letters(model, h) {
    let x = features(h);
    model.W.forEach((w, l) => {
      const out = model.b[l].slice();
      for (let i = 0; i < x.length; i++) if (x[i]) for (let j = 0; j < out.length; j++) out[j] += x[i] * w[i][j];
      x = l < model.W.length - 1 ? out.map(v => Math.max(0, v)) : out;
    });
    const m = Math.max(...x), e = x.map(v => Math.exp(v - m)), t = e.reduce((a, b) => a + b);
    return e.map(v => v / t);
  }

  // Which fingers are out: [thumb, index, middle, ring, little]
  function fingers(h) {
    const out = [d2(h[4], h[17]) > d2(h[3], h[17]) * 1.02 && d2(h[4], h[5]) > size(h) * .45];
    for (const b of [5, 9, 13, 17]) out.push(d2(h[b + 3], h[0]) > d2(h[b + 1], h[0]) * 1.12);
    return out;
  }
  const is = (f, s) => [...s].every((c, i) => c === '?' || (c === '1') === f[i]);

  function faceInfo(f) {
    if (!f) return null;
    const w = d2(f[234], f[454]) || 1e-3;
    return { w, brow: f[10], chin: f[152], mouth: mid(f[13], f[14]), eyes: mid(f[33], f[263]),
      open: d2(f[13], f[14]) / w,
      raise: (d2(f[105], f[159]) + d2(f[334], f[386])) / 2 / w };
  }

  // Everything the word rules need, once per frame.
  const frame = (t, hands, face) => ({ t, face: faceInfo(face), hands: hands.map(o => ({
    side: o.side, p: o.p, f: fingers(o.p), c: palm(o.p), s: size(o.p) })) });

  const track = (H, t, ms, side) => H.filter(f => f.t > t - ms).map(f => {
    const h = f.hands.find(x => x.side === side); return h && { t: f.t, h, face: f.face };
  }).filter(Boolean);
  const share = (a, fn) => a.length ? a.filter(fn).length / a.length : 0;
  const span = a => a.length ? a[a.length - 1].t - a[0].t : 0;
  const still = a => { const c = mid(...a.map(o => o.h.c)); return Math.max(...a.map(o => d2(o.h.c, c))) < a[0].h.s * .3; };

  // Counts direction changes bigger than `min`.
  function swings(v, min) {
    let n = 0, dir = 0, ext = v[0];
    for (const x of v) {
      if (dir >= 0 && x > ext || dir <= 0 && x < ext) { if (!dir && Math.abs(x - v[0]) > min) dir = Math.sign(x - v[0]); if (dir) ext = x; }
      else if (dir && Math.abs(x - ext) > min) { dir = -dir; ext = x; n++; }
    }
    return n;
  }
  // Total turn, in full circles, of a path around its middle; 0 if it is too small or flat.
  function circles(pts, minR) {
    const c = mid(...pts), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    if (Math.min(w, h) < minR || Math.min(w, h) / Math.max(w, h) < .35) return 0;
    let a = 0;
    for (let i = 1; i < pts.length; i++) {
      let d = Math.atan2(pts[i][1] - c[1], pts[i][0] - c[0]) - Math.atan2(pts[i-1][1] - c[1], pts[i-1][0] - c[0]);
      if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; a += d;
    }
    return Math.abs(a) / (2 * Math.PI);
  }

  const WORDS = ['I love you','Hello','Thank you','Yes','No','Please','Sorry','Mother','Father','Water'];
  function word(H, t) {
    const last = H[H.length - 1]; if (!last) return null;
    for (const { side } of last.hands) {
      const hold = track(H, t, 550, side), a = track(H, t, 1000, side), long = track(H, t, 1700, side);
      if (hold.length < 4 || span(hold) < 380) continue;
      const calm = still(hold), F = s => share(hold, o => is(o.h.f, s)) > .8;
      const face = hold.every(o => o.face), n = hold[hold.length - 1], fw = n.face && n.face.w;
      if (calm && F('11001')) return 'I love you';
      if (face && calm) {
        const near = (i, k, r) => hold.every(o => d2(o.h.p[i], o.face[k]) < o.face.w * r);
        if (F('?1110') && near(8, 'mouth', .5)) return 'Water';
        if (F('11111') && near(4, 'chin', .35)) return 'Mother';
        if (F('11111') && near(4, 'brow', .38)) return 'Father';
      }
      const open = s => share(s, o => is(o.h.f, '?1111')) > .8, fist = s => share(s, o => is(o.h.f, '?0000')) > .8;
      if (fw && a.length > 6 && a.every(o => o.face) && open(a)) {
        const p = a[0], q = a[a.length - 1], tip = o => mid(o.h.p[8], o.h.p[12]);
        const dx = Math.abs(tip(q)[0] - q.face.brow[0]) - Math.abs(tip(p)[0] - p.face.brow[0]);
        if (tip(p)[1] < p.face.eyes[1] + fw * .1 && d2(tip(p), p.face.brow) < fw * .85 && dx > fw * .4 && tip(q)[1] < q.face.chin[1]) return 'Hello';
        if (d2(tip(p), mid(p.face.mouth, p.face.chin)) < fw * .42 && tip(q)[1] - tip(p)[1] > fw * .35) return 'Thank you';
      }
      if (long.length > 10 && span(long) > 900) {
        const c = long.map(o => o.h.c), s = n.h.s;
        const chest = fw && n.h.c[1] > n.face.chin[1] + fw * .25, turn = chest ? circles(c, s * .3) : 0;
        if (turn > .95 && open(long)) return 'Please';
        if (turn > .95 && fist(long)) return 'Sorry';
        if (fist(long)) {   // the fist nods from the wrist
          const nod = long.map(o => (o.h.p[9][1] - o.h.p[0][1]) / o.h.s), move = long.map(o => o.h.p[9][1] / s);
          if (Math.max(swings(nod, .18), swings(move, .25)) >= 3) return 'Yes';
        }
        const pinch = long.map(o => d2(mid(o.h.p[8], o.h.p[12]), o.h.p[4]) / o.h.s);
        if (share(long, o => !o.h.f[3] && !o.h.f[4]) > .85 && swings(pinch, .35) >= 2 && Math.min(...pinch) < .4) return 'No';
      }
    }
    return null;
  }

  // Looks like part of a sign, not a spelled letter: hand at the face, two hands up, or the I-love-you shape.
  function wordLike(f) {
    if (f.hands.length > 1) return true;
    const h = f.hands[0]; if (is(h.f, '11001')) return true;
    return !!f.face && [h.c, h.p[8], h.p[4]].some(p => Math.abs(p[0] - (f.face.brow[0] + f.face.chin[0]) / 2) < f.face.w * .6 && p[1] > f.face.brow[1] - f.face.w * .15 && p[1] < f.face.chin[1] + f.face.w * .1);
  }

  // The two letters that are drawn in the air.
  function moving(H, t, probs, L) {
    const last = H[H.length - 1]; if (!last || !last.hands[0]) return null;
    const a = track(H, t, 1100, last.hands[0].side); if (a.length < 8 || span(a) < 350) return null;
    const s = a[0].h.s;
    if (share(a, o => is(o.h.f, '?0001')) > .7) {
      const p = a.map(o => o.h.p[20]), low = p.reduce((m, q, i) => q[1] > p[m][1] ? i : m, 0);
      const top = p.slice(0, low + 1).reduce((m, q) => q[1] < m[1] ? q : m, p[0]), end = p[p.length - 1];
      if (p[low][1] - top[1] > s * .6 && Math.abs(end[0] - top[0]) > s * .35) return 'J';
    }
    if (share(a, o => is(o.h.f, '?1000')) > .7) {
      const p = a.map(o => o.h.p[8]);
      if (swings(p.map(q => q[0]), s * .35) >= 2 && p[p.length - 1][1] - p[0][1] > s * .35) return 'Z';
    }
    return null;
  }

  // Taught signs: a clip becomes 12 evenly spaced frames, compared one to one.
  const N = 12;
  function clip(frames) {
    if (frames.length < 4) return null;
    const t0 = frames[0].t, t1 = frames[frames.length - 1].t, out = [];
    if (t1 - t0 < 250) return null;
    let j = 0;
    for (let i = 0; i < N; i++) {
      const t = t0 + (t1 - t0) * i / (N - 1);
      while (j < frames.length - 1 && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
      const f = frames[j], row = {};
      for (const h of f.hands) {
        const k = h.s, sh = h.p.map(p => [+((p[0] - h.c[0]) / k).toFixed(3), +((p[1] - h.c[1]) / k).toFixed(3)]);
        row[h.side] = { sh, at: f.face ? [(h.c[0] - f.face.mouth[0]) / f.face.w, (h.c[1] - f.face.mouth[1]) / f.face.w].map(v => +v.toFixed(3)) : null,
          mv: [h.c[0] / k, h.c[1] / k].map(v => +v.toFixed(3)) };
      }
      out.push(row);
    }
    // movement is measured from the clip's own start
    for (const s of ['L', 'R']) { const f0 = out.find(r => r[s]); if (f0) { const b = f0[s].mv.slice(); for (const r of out) if (r[s]) r[s].mv = [r[s].mv[0] - b[0], r[s].mv[1] - b[1]]; } }
    return out;
  }
  function gap(a, b) {
    let tot = 0, n = 0;
    for (let i = 0; i < N; i++) for (const s of ['L', 'R']) {
      const p = a[i][s], q = b[i][s];
      if (!p && !q) continue; n++;
      if (!p || !q) { tot += 1; continue; }
      let d = 0; for (let k = 0; k < 21; k++) d += d2(p.sh[k], q.sh[k]);
      tot += d / 21 + .3 * Math.min(2, d2(p.mv, q.mv)) + (p.at && q.at ? .25 * Math.min(2, d2(p.at, q.at)) : 0);
    }
    return n ? tot / n : 9;
  }
  function limit(clips) {
    let m = 0, n = 0;
    for (let i = 0; i < clips.length; i++) for (let j = 0; j < i; j++) { m += gap(clips[i], clips[j]); n++; }
    return Math.min(.5, Math.max(.27, n ? m / n * 1.35 : .3));
  }
  function taught(H, t, signs, ms) {
    let best = null;
    for (const len of [ms, ms * .7]) {
      const c = clip(H.filter(f => f.t > t - len)); if (!c || !c[N - 1].L && !c[N - 1].R) continue;
      for (const s of signs) {
        const lim = limit(s.clips);
        for (const k of s.clips) { const r = gap(c, k) / lim; if (r < 1 && (!best || r < best.r)) best = { name: s.name, r }; }
      }
    }
    return best;
  }
  return { features, letters, fingers, frame, word, wordLike, moving, clip, gap, taught, WORDS, faceInfo, size, palm };
})();
if (typeof module !== 'undefined') module.exports = Sign;
