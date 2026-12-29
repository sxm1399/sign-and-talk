{
const $ = id => document.getElementById(id), MP = 'mp/';
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
const cam = $('cam'), text = $('text');
let model, shapes, stage, mode = 'both', live = false, stream = null, run = 0;
let hist = [], hands = [], face = null, aspect = 4 / 3, ema = null;
let signs = store.get('signs', []), recording = null;
const say = m => { $('say').textContent = m || ''; $('say').hidden = !m; };

/* ---- text ---- */
text.value = store.get('text', '');
const keep = () => store.set('text', text.value);
const add = (s, word) => { const v = text.value; text.value = word ? v + (v && !/\s$/.test(v) ? ' ' : '') + s + ' ' : v + s; keep(); text.scrollTop = text.scrollHeight; };
text.oninput = keep;
$('space').onclick = () => add(' ');
$('back').onclick = () => { const v = text.value; text.value = /\s$/.test(v) && mode !== 'spell' ? v.replace(/\S+\s*$/, '') : v.slice(0, -1); keep(); };
$('clear').onclick = () => { text.value = ''; keep(); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(text.value); $('copy').textContent = 'Copied'; } catch { text.select(); $('copy').textContent = 'Press Ctrl+C'; } setTimeout(() => $('copy').textContent = 'Copy', 1500); };
$('use').onclick = () => { const v = text.value.trim(); if (v) { store.set('talk-draft', [store.get('talk-draft', ''), v].filter(Boolean).join(' ')); text.value = ''; keep(); } location.href = '../'; };
if (!window.speechSynthesis) $('speak').hidden = true;
$('speak').onclick = () => { speechSynthesis.cancel(); if (text.value.trim()) speechSynthesis.speak(new SpeechSynthesisUtterance(text.value.toLowerCase())); };

/* ---- reading ---- */
let top = -1, since = 0, done = false, moveBlock = 0, gone = 0, spaced = true, lastWord = '', wordAt = 0, lastAdd = { c: '', t: 0 }, shown = { t: 0 }, brow = null, home = null, emaT = 0;
const alt = $('alt'); alt.innerHTML = '<div><span></span><span class="bar"><i></i></span><span></span></div>'.repeat(3);
function big(s, word) { $('big').textContent = s; $('big').className = word ? 'w' : ''; }
function showAlt(p) {
  const L = model.L, o = p ? [...p.keys()].sort((a, b) => p[b] - p[a]).slice(0, 3) : [];
  [...alt.children].forEach((r, i) => { const k = o[i], v = k == null ? 0 : p[k]; r.children[0].textContent = k == null ? '–' : L[k]; r.children[1].firstChild.style.width = v * 100 + '%'; r.children[2].textContent = k == null ? '' : Math.round(v * 100) + '%'; });
}
function commitWord(w, t) {
  if (w === lastWord && t - wordAt < 1500) { wordAt = t; return; }   // still holding the same sign
  if (t - wordAt < 900) return;
  if (live && t - lastAdd.t < 2500 && lastAdd.c && new RegExp('(^|\\s)' + lastAdd.c + '$').test(text.value)) text.value = text.value.slice(0, -1);   // the sign began with a letter's handshape
  lastAdd = { c: '', t: 0 }; lastWord = w; wordAt = t; big(w, true); shown = { t, word: true }; $('hold').style.width = '100%'; if (live) add(w, true); spaced = true;
  hist = [];
}
function letterTap(c, t, instead) {
  if (live) { if (instead && t - lastAdd.t < 2200 && text.value.endsWith(lastAdd.c) && instead.includes(lastAdd.c)) text.value = text.value.slice(0, -1); add(c); }
  lastAdd = { c, t }; spaced = false;
}
function read(t) {
  const f = Sign.frame(t, hands, face); hist.push(f); while (hist.length && hist[0].t < t - 2600) hist.shift();
  if (f.face) {
    const r = f.face.raise; brow = brow == null ? r : brow + (r - brow) * (r > brow * 1.12 ? .002 : .03);
    $('look').textContent = (r > brow * 1.13 ? 'Eyebrows raised, which marks a yes/no question in ASL.' : 'Eyebrows level.') + (f.face.open > .07 ? ' Mouth open.' : ' Mouth closed.');
  }
  if (recording) { recording.push(f); return; }
  if (!hands.length) {
    gone = gone || t; ema = null; top = -1; done = false; showAlt(null); $('hold').style.width = 0;
    if (t - shown.t > 1500 || !shown.word) big('–');
    if (live && mode !== 'word' && !spaced && t - gone > 900) { add(' '); spaced = true; }
    return;
  }
  gone = 0;
  const h = f.hands[0], p = Sign.letters(model, h.p);
  const mixIn = 1 - Math.exp(-(t - emaT) / 110); emaT = t;   // by time, so slow computers read just as fast
  ema = ema ? ema.map((v, i) => v + (p[i] - v) * mixIn) : p;
  if (signs.length) { const s = Sign.taught(hist, t, signs, 1600); if (s) return commitWord(s.name, t); }
  if (mode !== 'spell') {
    const w = Sign.word(hist, t); if (w) return commitWord(w, t);
    if (shown.word && t - shown.t < 1100) { since = t; return; }   // leave the word on screen
    if (mode === 'word') { if (t - shown.t > 1500) { big('…', true); $('hold').style.width = 0; } return; }
    if (Sign.wordLike(f)) { showAlt(null); big('…', true); $('hold').style.width = 0; since = t; top = -1; done = false; return; }   // at the face, or two hands: wait for the sign
  }
  showAlt(ema);
  const m = t > moveBlock && Sign.moving(hist, t, ema, model.L);
  if (m) { big(m); letterTap(m, t, m === 'J' ? 'IY' : 'DGXL'); moveBlock = t + 1400; done = true; top = -1; since = t; shown = { t }; hist = []; return; }
  if (t < moveBlock) return;
  const k = ema.indexOf(Math.max(...ema)), sure = ema[k] > .6;
  const past = hist.filter(q => q.t > t - 250 && q.hands[0]), quick = past.length > 1 && Math.hypot(h.c[0] - past[0].hands[0].c[0], h.c[1] - past[0].hands[0].c[1]) > h.s * .3;
  if (done && k === top && home && Math.hypot(h.c[0] - home[0], h.c[1] - home[1]) > h.s * .7) { done = false; since = t; home = h.c; }  // slide sideways for a double letter
  if (k !== top) { top = k; since = t; done = false; home = null; }
  if (!sure || quick) since = Math.max(since, t - 100);
  big(sure ? model.L[k] : '?');
  const need = 750, prog = done ? 1 : Math.min(1, (t - since) / need); $('hold').style.width = prog * 100 + '%';
  if (prog === 1 && !done) { done = true; home = h.c; letterTap(model.L[k], t); }
}

/* ---- demo hand until a camera or video starts ---- */
const seq = [...'HELO']; let pick = null, demoT0 = 0;
const poseOf = l => { const a = shapes.hands[l]; return Array.from({ length: 21 }, (_, i) => a.slice(i * 3, i * 3 + 3)); };
let dfrom, dto, dkey = '', dAt = 0;
function demo(t) {
  const want = pick || seq[Math.floor(Math.max(0, t - demoT0) / 1900) % 4];
  if (want !== dkey) { dfrom = dto ? now(t) : poseOf(want); dto = poseOf(want); dkey = want; dAt = t; }
  const P = now(t), c = Sign.palm(P), sway = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : Math.sin(t / 900) * .012;
  hands = [{ side: 'R', p: P.map(p => [(p[0] - c[0]) * .46 + aspect * .3 + sway, (p[1] - c[1]) * .46 + .54, p[2] * .46]) }];
  const V = shapes.faceV, yaw = sway * 14, cs = Math.cos(yaw), sn = Math.sin(yaw); face = [];
  for (let i = 0; i < V.length; i += 3) { const x = V[i] * cs + V[i + 2] * sn, z = V[i + 2] * cs - V[i] * sn; face.push([x * .036 + aspect * .73, .46 - V[i + 1] * .036, -z * .036]); }
}
function now(t) { const k = Math.max(0, Math.min(1, (t - dAt) / 350)), e = k * k * (3 - 2 * k); return dto.map((p, i) => p.map((v, j) => dfrom[i][j] + (v - dfrom[i][j]) * e)); }

/* ---- tracking ---- */
let H, F, gotHands, gotFace;
const src = s => new Promise((ok, no) => { const e = document.createElement('script'); e.src = s; e.onload = ok; e.onerror = () => no(Error('Could not load ' + s)); document.head.append(e); });
async function loadTrackers() {
  if (H) return;
  say('Loading the hand tracker, step 1 of 2 (about 16 MB the first time)…'); await src(MP + 'hands.js');
  const h = new Hands({ locateFile: f => MP + f });
  h.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: .5, minTrackingConfidence: .5 }); h.onResults(r => gotHands = r); await h.initialize();
  const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 64, 64); await h.send({ image: c });
  say('Loading the face tracker, step 2 of 2 (about 10 MB the first time)…'); await src(MP + 'face_mesh.js');
  const f = new FaceMesh({ locateFile: f => MP + f });
  f.setOptions({ maxNumFaces: 1, refineLandmarks: true, minDetectionConfidence: .5, minTrackingConfidence: .5 }); f.onResults(r => gotFace = r); await f.initialize(); await f.send({ image: c });
  H = h; F = f;
}
const smooth = new Map();
function ease(key, P) {   // steady when still, quick when moving
  const o = smooth.get(key), s = Math.max(1e-3, Math.hypot(P[0][0] - P[9][0], P[0][1] - P[9][1]));
  const q = !o || o.length !== P.length ? P : P.map((p, i) => { const d = Math.hypot(p[0] - o[i][0], p[1] - o[i][1]) / s, a = Math.min(1, .35 + d * 6); return p.map((v, k) => o[i][k] + (v - o[i][k]) * a); });
  smooth.set(key, q); return q;
}
async function loop(id) {
  let last = -1, n = 0, lastFace = 0, lastHand = 0, heldHands = [];
  const tick = async () => {
    if (id !== run) return;
    try {
      if (cam.readyState >= 2 && cam.currentTime !== last && cam.videoWidth) {
        last = cam.currentTime; aspect = cam.videoWidth / cam.videoHeight;
        await H.send({ image: cam }); if (id !== run) return;
        if (n++ % 2 === 0) { await F.send({ image: cam }); if (id !== run) return; }
        const t = performance.now(), A = p => [p.x * aspect, p.y, p.z * aspect], used = {};
        hands = (gotHands.multiHandLandmarks || []).map((l, i) => { let side = gotHands.multiHandedness[i].label === 'Left' ? 'R' : 'L'; if (used[side]) side = side === 'R' ? 'L' : 'R'; used[side] = 1; return { side, p: ease(side, l.map(A)) }; })
          .sort((a, b) => a.side < b.side ? 1 : -1);
        if (hands.length) { heldHands = hands; lastHand = t; } else if (t - lastHand < 300) { hands = heldHands; used.L = used.R = 1; }  // ride out a missed frame or two
        for (const s of ['L', 'R']) if (!used[s]) smooth.delete(s);
        const fl = gotFace && gotFace.multiFaceLandmarks && gotFace.multiFaceLandmarks[0];
        if (fl) { face = ease('face', fl.map(A)); lastFace = t; } else if (t - lastFace > 700) { face = null; smooth.delete('face'); }
        read(t); stage.draw(hands, face, aspect);
      }
    } catch (e) { console.error(e); stop(); say('Tracking stopped: ' + e.message + ' Press Start camera to try again.'); return; }
    requestAnimationFrame(tick);
  };
  tick();
}
function idle() { const id = ++run; demoT0 = performance.now(); aspect = 4 / 3; const go = t => { if (id !== run) return; demo(t); read(t); stage.draw(hands, face, aspect); requestAnimationFrame(go); }; requestAnimationFrame(go); }
function fresh() { hist = []; ema = null; top = -1; done = false; spaced = true; lastWord = ''; brow = null; smooth.clear(); gotFace = gotHands = null; }
function stop() {
  if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; cam.pause(); cam.srcObject = null; if (cam.src) { URL.revokeObjectURL(cam.src); cam.removeAttribute('src'); cam.load(); }
  live = false; $('start').textContent = 'Start camera'; $('start').disabled = false; $('tag').textContent = 'Demo hand'; fresh(); idle();
}
async function begin(open, tag) {
  $('start').disabled = true;
  try {
    await open(); await loadTrackers(); await cam.play();
    fresh(); live = true; say(''); $('tag').textContent = tag; $('start').textContent = 'Stop'; loop(++run);
  } catch (e) {
    console.error(e); stop();
    say(e.name === 'NotAllowedError' ? 'The camera is blocked here. Allow it if you are asked, then press Start camera again. You can also allow it in your browser settings.' : e.name === 'NotFoundError' ? 'No camera was found. Plug one in, or use a video.' : e.name === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.' : 'Could not start: ' + e.message);
  }
  $('start').disabled = false;
}
$('start').onclick = () => {
  if (live) return stop();
  begin(async () => {
    if (!navigator.mediaDevices) throw Object.assign(Error('no camera'), { name: 'NotAllowedError' });
    say('Waiting for the camera…');
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 720 }, facingMode: 'user' } }); cam.srcObject = stream;
    stream.getVideoTracks()[0].onended = () => { if (live) { stop(); say('The camera was disconnected.'); } };
  }, 'Camera on');
};
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (live) stop(); begin(async () => { cam.src = URL.createObjectURL(f); cam.loop = false; }, 'Your video'); };
cam.onended = () => say('The video has ended. Press Stop, then choose another or start the camera.');

/* ---- controls ---- */
function setMode(m) { mode = m; for (const [b, v] of [['mBoth', 'both'], ['mWord', 'word'], ['mSpell', 'spell']]) $(b).setAttribute('aria-pressed', m === v); $('pSpell').hidden = m === 'word'; $('pWord').hidden = m === 'spell'; alt.hidden = m === 'word'; hist = []; top = -1; big('–'); if (!face) $('look').textContent = ''; store.set('mode2', m); }
$('mBoth').onclick = () => setMode('both'); $('mSpell').onclick = () => setMode('spell'); $('mWord').onclick = () => setMode('word');
const HOW = { 'I love you': 'Thumb, index and little finger out, middle two folded. Hold.', Hello: 'Flat hand at your forehead, then move it outward.', 'Thank you': 'Fingertips at your chin, then bring the flat hand down and forward.', Yes: 'Make a fist and nod it up and down.', No: 'Tap index and middle finger onto your thumb, twice.', Please: 'Flat hand on your chest, moving in a circle.', Sorry: 'Fist on your chest, moving in a circle.', Mother: 'Open hand, thumb at your chin. Hold.', Father: 'Open hand, thumb at your forehead. Hold.', Water: 'Three middle fingers up, index finger at your chin. Hold.' };
$('words').innerHTML = Sign.WORDS.map(w => `<p><b>${w}</b>${HOW[w]}</p>`).join('');
function mine() {
  $('none').hidden = signs.length > 0; $('mine').replaceChildren(...signs.map(s => {
    const d = document.createElement('div'), b = document.createElement('b'), more = document.createElement('button'), del = document.createElement('button');
    b.textContent = s.name; more.textContent = 'Add example'; del.textContent = 'Remove'; more.onclick = () => record(s.name, 1); del.onclick = () => { signs = signs.filter(x => x !== s); store.set('signs', signs); mine(); }; d.append(b, more, del); return d; }));
}
let busy = false; const wait = ms => new Promise(r => setTimeout(r, ms));
async function record(name, times) {
  if (busy) return; if (!live) { $('stage').scrollIntoView({ block: 'center' }); return say('Start the camera first, then record.'); }
  busy = true; $('rec').disabled = true; $('stage').scrollIntoView({ block: 'center' }); say(''); let got = [];
  try {
    for (let i = 0, tries = 0; i < times && tries < times + 3; tries++) {
      for (const c of [3, 2, 1]) { $('count').textContent = c; await wait(650); if (!live) return; }
      $('count').textContent = 'Sign now'; recording = []; await wait(1700); const r = recording; recording = null; if (!live) return;
      const c = r.filter(f => f.hands.length).length > r.length * .6 && Sign.clip(r);
      if (c) { got.push(c); i++; $('count').textContent = i < times ? `Got ${i} of ${times}` : 'Saved'; } else $('count').textContent = 'No hand seen, again';
      await wait(800);
    }
    if (got.length) { let s = signs.find(x => x.name === name); if (!s) signs.push(s = { name, clips: [] }); s.clips = s.clips.concat(got).slice(-8); if (!store.set('signs', signs)) say('Learned for now, but this browser will not keep it after you leave.'); mine(); $('name').value = ''; }
    else say('No hand was in view long enough, so nothing was saved.');
  } finally { recording = null; busy = false; hist = []; $('count').textContent = ''; $('rec').disabled = false; }
}
$('teach').onsubmit = e => { e.preventDefault(); const n = $('name').value.trim(); if (!n) return $('name').focus(); record(n, 3); };

/* ---- start ---- */
(async () => {
  try {
    [model, shapes] = await Promise.all(['model.json', 'shapes.json'].map(async f => { const r = await fetch(f); if (!r.ok) throw Error(f + ' did not load'); return r.json(); }));
    stage = new Stage($('gl'), $('over'), shapes);
  } catch (e) { console.error(e); $('start').disabled = true; return say('This page needs 3D graphics (WebGL) and could not start: ' + e.message); }
  document.querySelectorAll('[data-o]').forEach(b => { const k = b.dataset.o, v = store.get('see', {})[k]; if (v != null) stage.opt[k] = v; const put = () => { b.setAttribute('aria-pressed', stage.opt[k]); cam.style.opacity = stage.opt.picture ? 1 : 0; }; put(); b.onclick = () => { stage.opt[k] = !stage.opt[k]; store.set('see', stage.opt); put(); }; });
  $('lets').innerHTML = [...model.L].map(l => { const P = poseOf(l), x = P.map(p => -p[0]), y = P.map(p => p[1]), a = Math.min(...x), b = Math.min(...y), w = Math.max(...x) - a, h = Math.max(...y) - b;
    return `<button data-l="${l}" aria-pressed="false" aria-label="Show ${l}"><svg viewBox="${a - .12} ${b - .12} ${w + .24} ${h + .24}" fill="none" stroke-linecap="round">${Stage.BONES.map(([i, j]) => `<path d="M${x[i]} ${y[i]}L${x[j]} ${y[j]}" stroke="#ff6f51" stroke-width=".1"/>`).join('')}${[4, 8, 12, 16, 20].map(i => `<circle cx="${x[i]}" cy="${y[i]}" r=".07" fill="#ffd23f" stroke="#28121e" stroke-width=".02"/>`).join('')}</svg>${l}</button>`; }).join('');
  $('lets').onclick = e => { const b = e.target.closest('button'); if (!b) return; pick = pick === b.dataset.l ? null : b.dataset.l; for (const x of $('lets').children) x.setAttribute('aria-pressed', x.dataset.l === pick); if (live) { say('Stop the camera to see the 3D hand make this letter.'); setTimeout(() => say(''), 2500); } else $('stage').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  mine(); setMode(store.get('mode2', 'both')); idle();
})();
}
