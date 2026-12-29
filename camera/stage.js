// Draws the CGI hands and face over the camera picture with three.js.
class Stage {
  constructor(gl, over, shapes) {
    this.gl = gl; this.over = over; this.ctx = over.getContext('2d'); this.shapes = shapes;
    this.opt = { picture: true, face: true, surface: true, points: true, numbers: false };
    const T = THREE, r = this.r = new T.WebGLRenderer({ canvas: gl, alpha: true, antialias: true });
    r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.outputEncoding = T.sRGBEncoding;
    this.scene = new T.Scene(); this.cam = new T.OrthographicCamera(0, 1, 0, -1, -4000, 4000);
    const light = (c, i, x, y, z) => { const l = new T.DirectionalLight(c, i); l.position.set(x, y, z); this.scene.add(l); };
    this.scene.add(new T.HemisphereLight(0xffffff, 0x4a3560, .55));
    light(0xfff1df, .85, -1, 1.3, 1.6); light(0xb58cff, .7, 1.6, -.2, -.3);
    this.hands = [this.makeHand(), this.makeHand()]; this.makeFace();
  }
  // A hand is one skin made of rings of points: five finger tubes, a palm and the web of the thumb.
  makeHand() {
    const T = THREE, g = new T.Group(), tri = [], line = [], skins = [];
    let n = 0;
    const tube = (rings, sides, extra) => {
      const base = n; n += rings * sides + 1;
      for (let r = 0; r < rings - 1; r++) for (let k = 0; k < sides; k++) {
        const a = base + r * sides + k, b = base + r * sides + (k + 1) % sides, c = a + sides, d = b + sides;
        tri.push(a, b, c, b, d, c); line.push(a, b, a, c, b, c);
      }
      const top = base + rings * sides, last = base + (rings - 1) * sides;   // close the end
      for (let k = 0; k < sides; k++) { tri.push(last + k, last + (k + 1) % sides, top); line.push(last + k, last + (k + 1) % sides, last + k, top); }
      skins.push({ base, rings, sides, ...extra });
    };
    for (const f of Stage.FINGERS) tube(12, 9, { finger: f });
    tube(9, 18, { palm: true }); tube(6, 10, { web: true });
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3)); geo.setIndex(tri);
    const lg = new T.BufferGeometry(); lg.setAttribute('position', geo.attributes.position); lg.setIndex(line);
    const solid = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xff7a5c, roughness: .5, metalness: .1, side: T.DoubleSide, transparent: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
    const wire = new T.LineSegments(lg, new T.LineBasicMaterial({ color: 0xfff1ec, transparent: true, opacity: .34 }));
    const dots = new T.Points(geo, new T.PointsMaterial({ color: 0xffffff, size: 2.2 * this.r.getPixelRatio(), sizeAttenuation: false, map: this.disc(), alphaTest: .5, transparent: true }));
    const front = new T.Mesh(geo, new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));   // hides the far side
    front.renderOrder = -1; g.add(front, solid, wire, dots); g.traverse(o => o.frustumCulled = false); g.visible = false; this.scene.add(g);
    return { g, geo, solid, wire, dots, skins };
  }
  disc() {
    if (this.dot) return this.dot;
    const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = 32; x.fillStyle = '#fff'; x.arc(16, 16, 15, 0, 7); x.fill();
    return this.dot = new THREE.CanvasTexture(c);
  }
  shapeHand(m, P, s) {
    const V = THREE.Vector3, A = m.geo.attributes.position, v = (a, b, k) => a.clone().lerp(b, k);
    const n = P[5].clone().sub(P[0]).cross(P[17].clone().sub(P[0])); if (n.lengthSq() < 1e-6) n.set(0, 0, 1); n.normalize();
    const put = (i, p) => A.setXYZ(i, p.x, p.y, p.z);
    const ring = (k, r, c, X, Y) => { for (let q = 0; q < k.sides; q++) { const a = q / k.sides * 2 * Math.PI; put(k.base + r * k.sides + q, c.clone().addScaledVector(X, Math.cos(a)).addScaledVector(Y, Math.sin(a))); } };
    for (const k of m.skins) {
      if (k.finger) {
        const pts = k.finger.map(i => P[i]); pts[0] = v(pts[0], P[0], k.finger[0] === 1 ? .22 : .2);
        const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), end = pts[3].clone().sub(pts[2]).normalize(), tip = Stage.R[k.finger[3]] * s;
        let side = null;
        for (let r = 0; r < k.rings; r++) {
          const over = Math.max(0, r - (k.rings - 3)), u = Math.min(1, r / (k.rings - 3)), c = path.getPoint(u), t = over ? end : path.getTangent(u);
          const w = u * 3, j = Math.min(2, w | 0), rad = s * (Stage.R[k.finger[j]] * (1 - w + j) + Stage.R[k.finger[j + 1]] * (w - j)) * (1 + .06 * Math.cos(w * 2 * Math.PI)) * [1, .86, .55][over] * (r === 0 ? .55 : r === 1 ? .92 : 1);
          if (over) c.addScaledVector(end, tip * [0, .5, .85][over]);
          if (!side) side = new V().crossVectors(t, n); side.addScaledVector(t, -side.dot(t)); if (side.lengthSq() < 1e-6) side.set(1, 0, 0).addScaledVector(t, -t.x); side.normalize();
          ring(k, r, c, side.clone().multiplyScalar(rad), new V().crossVectors(side, t).multiplyScalar(rad * .92));
        }
        put(k.base + k.rings * k.sides, pts[3].clone().addScaledVector(end, tip * .98));
      } else if (k.palm) {
        const across = P[17].clone().sub(P[5]).normalize(), K = [P[5], P[9], P[13], P[17]], wrist = q => P[0].clone().addScaledVector(across, (q - .45) * s * .52);
        const knuckle = q => { const w = Math.max(0, Math.min(3, q * 3)), j = Math.min(2, w | 0); return v(K[j], K[j + 1], w - j); };
        for (let r = 0; r < k.rings; r++) {
          const f = r / (k.rings - 1), e = f, pinch = [.45, .82][r] || 1, h = e * 1.06 - .1 + (r === 0 ? .03 : 0), thick = s * (.15 + .035 * Math.sin(e * Math.PI) - .035 * e);
          for (let q = 0; q < k.sides; q++) {
            const a = q / k.sides * 2 * Math.PI, x = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** .75, u = (x + 1) / 2;
            const y = .5 + (u - .5) * pinch, end = r === k.rings - 1 ? .7 : 1, p = v(wrist(y), knuckle(y), h).addScaledVector(across, x * s * (.05 + .05 * e) * pinch).addScaledVector(n, Math.sin(a) * thick * pinch * end);
            put(k.base + r * k.sides + q, p);
          }
        }
        put(k.base + k.rings * k.sides, v(P[9], P[13], .5));
      } else {   // thumb base to index knuckle
        for (let r = 0; r < k.rings; r++) {
          const e = r / (k.rings - 1), lo = v(P[1], P[0], .25), hi = v(P[2], P[1], .15), c0 = v(lo, v(P[0], P[5], .3), e), c1 = v(hi, v(P[0], P[5], .82), e), c = v(c0, c1, .5);
          c.addScaledVector(c1.clone().sub(c0), -.08 * Math.sin(e * Math.PI));
          ring(k, r, c, c1.clone().sub(c0).multiplyScalar(.52), n.clone().multiplyScalar(s * (.13 - .03 * Math.sin(e * Math.PI))));
        }
        put(k.base + k.rings * k.sides, v(P[0], P[5], .56));
      }
    }
    A.needsUpdate = true; m.geo.computeVertexNormals();
  }
  makeFace() {
    const T = THREE, geo = this.fgeo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(468 * 3), 3)); geo.setIndex(this.shapes.faceF);
    const g = this.face = new T.Group();
    this.fsolid = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xb9addf, roughness: .55, metalness: .08, side: T.DoubleSide, transparent: true }));
    const edges = new Set(), F = this.shapes.faceF, line = [];
    for (let i = 0; i < F.length; i += 3) for (const [a, b] of [[0,1],[1,2],[2,0]]) { const p = F[i+a], q = F[i+b], k = p < q ? p + '_' + q : q + '_' + p; if (!edges.has(k)) { edges.add(k); line.push(p, q); } }
    this.lgeo = new T.BufferGeometry(); this.lgeo.setAttribute('position', geo.attributes.position); this.lgeo.setIndex(line);
    this.fline = new T.LineSegments(this.lgeo, new T.LineBasicMaterial({ color: 0xe9e2ff, transparent: true, opacity: .4 }));
    const eye = c => new T.Mesh(new T.SphereGeometry(1, 20, 16), new T.MeshStandardMaterial({ color: c, roughness: .2 }));
    this.eyes = [0, 1].map(() => { const w = eye(0xfdfbff), i = eye(0x33204d); g.add(w, i); return [w, i]; });
    g.add(this.fsolid, this.fline); g.traverse(o => o.frustumCulled = false); g.visible = false; this.scene.add(g);
  }
  resize() {
    const b = this.gl.parentElement.getBoundingClientRect(), w = Math.max(1, b.width), h = Math.max(1, b.height), k = Math.min(2, devicePixelRatio || 1);
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; this.k = k; this.r.setSize(w, h, false); this.over.width = w * k; this.over.height = h * k;
    this.cam.right = w; this.cam.bottom = -h; this.cam.updateProjectionMatrix();
  }
  // Points come in picture heights; `aspect` is picture width / height. Picture covers the stage and is mirrored.
  map(p, aspect) {
    const H = Math.max(this.h, this.w / aspect), x = this.w / 2 - (p[0] - aspect / 2) * H, y = this.h / 2 + (p[1] - .5) * H;
    return [x, -y, -(p[2] || 0) * H];
  }
  draw(hands, face, aspect) {
    this.resize();
    const c = this.ctx, T = THREE, o = this.opt; c.setTransform(this.k, 0, 0, this.k, 0, 0); c.clearRect(0, 0, this.w, this.h);
    this.hands.forEach((m, i) => {
      const h = hands[i]; m.g.visible = !!h && (o.surface || o.points); if (!h) return;
      const P = h.p.map(p => { const q = this.map(p, aspect); q[2] += 700; return new T.Vector3(...q); });
      const s = Math.max(P[0].distanceTo(P[9]), P[5].distanceTo(P[17]) * 1.2);
      this.shapeHand(m, P, s);
      m.solid.visible = o.surface; m.solid.material.opacity = o.picture ? .72 : 1; m.wire.visible = m.dots.visible = o.points; m.wire.material.opacity = o.surface ? .34 : .75;
      if (o.points) P.forEach((p, i) => { c.beginPath(); c.arc(p.x, -p.y, i && i % 4 === 0 ? 3.2 : 2.4, 0, 7); c.fillStyle = '#ffd23f'; c.fill(); });
      if (o.numbers) { c.font = '600 13px "Archivo",sans-serif'; c.lineWidth = 3; c.strokeStyle = '#1b1424'; c.fillStyle = '#fff'; P.forEach((p, i) => { c.strokeText(i, p.x + 7, -p.y - 6); c.fillText(i, p.x + 7, -p.y - 6); }); }
    });
    const show = !!face && o.face; this.face.visible = show && (o.surface || o.points);
    if (show) {
      const a = this.fgeo.attributes.position, P = face.map(p => this.map(p, aspect));
      for (let i = 0; i < 468; i++) a.setXYZ(i, ...P[i]);
      a.needsUpdate = true; this.fgeo.computeVertexNormals();
      this.fsolid.visible = o.surface; this.fsolid.material.opacity = o.picture ? .5 : 1; this.fsolid.material.depthWrite = !o.picture;
      this.fline.visible = o.points; this.fline.material.opacity = o.surface ? .28 : .7;
      [[33, 133, 468], [362, 263, 473]].forEach(([p, q, r], i) => {
        const w = Math.hypot(P[p][0] - P[q][0], P[p][1] - P[q][1]), I = P[r] || [0, 1, 2].map(k => (P[p][k] + P[q][k]) / 2), [e, d] = this.eyes[i];
        const m = [0, 1, 2].map(k => (P[p][k] + P[q][k]) / 2);
        e.position.set(m[0], m[1], m[2] - w * .42); e.scale.setScalar(w * .5); d.position.set(I[0], I[1], m[2] - w * .1); d.scale.setScalar(w * .21);
        e.visible = d.visible = o.surface && !o.picture;
      });
      if (o.points) { c.fillStyle = '#fff'; for (let i = 0; i < P.length; i++) c.fillRect(P[i][0] - .8, -P[i][1] - .8, 1.6, 1.6);
        c.fillStyle = '#ffd23f'; for (const i of Stage.KEY) { c.beginPath(); c.arc(P[i][0], -P[i][1], 2.4, 0, 7); c.fill(); } }
      if (o.numbers) { c.font = '600 13px "Archivo",sans-serif'; c.lineWidth = 3; c.strokeStyle = '#1b1424'; c.fillStyle = '#ffd23f'; for (const i of [10, 152, 234, 454, 1, 13]) { c.strokeText(i, P[i][0] + 5, -P[i][1] - 4); c.fillText(i, P[i][0] + 5, -P[i][1] - 4); } }
    }
    this.r.render(this.scene, this.cam);
  }
}
Stage.FINGERS = [[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,15,16],[17,18,19,20]];
Stage.BONES = [[0,1],[1,2],[2,3],[3,4],[5,6],[6,7],[7,8],[9,10],[10,11],[11,12],[13,14],[14,15],[15,16],[17,18],[18,19],[19,20],[0,5],[0,9],[0,13],[0,17],[5,9],[9,13],[13,17],[1,5]];
Stage.R = [.2,.17,.135,.115,.1,.145,.115,.1,.088,.145,.118,.103,.09,.14,.11,.097,.085,.13,.1,.088,.077];
Stage.KEY = [70,63,105,66,107,336,296,334,293,300,33,160,158,133,153,144,362,385,387,263,373,380,61,40,37,0,267,270,291,321,314,17,84,91,13,14,1,152,10];
