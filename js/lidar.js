// SurfaceMgr card demo: lidar scan -> Delaunay TIN -> hillshade -> stream bank delineation,
// looping on a new random meandering stream valley.
(() => {
  const canvas = document.getElementById('lidar-demo');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const elStage = document.getElementById('lidar-stage');
  const elPts = document.getElementById('lidar-pts');
  const elTris = document.getElementById('lidar-tris');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const N = 420;           // lidar returns per cycle
  const Z = 90;             // vertical exaggeration for shading (px per unit height)
  let W, H, terrain, pts, tris, phase, t0, scanY, inserted;

  // Preview hook: ?at=7000 fast-forwards the loop to 7 s with a fake clock (for screenshots)
  const at = +new URLSearchParams(location.search).get('at') || 0;
  let fake = at ? 0 : null;
  const clock = () => (fake === null ? performance.now() : fake);

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Random stream valley. The channel is a sine-generated curve (the classic meander model:
  // heading swings as w*sin(2*pi*s/L) along the path), so bends loop back on themselves.
  // It sits in a floodplain belt between valley walls, sloping downstream. Heights are 0..1.
  function makeTerrain() {
    const R = Math.random, TAU = Math.PI * 2;
    // Kinoshita curve: sine-generated heading plus a skew term, so bends lean like real ones
    const js = (R() < 0.5 ? -1 : 1) * (0.02 + R() * 0.03), jf = 0.02 + R() * 0.02;
    const waves = 1.7 + R() * 0.5, phi = R() * TAU, down = R() < 0.5;
    let omega = 1.6 + R() * 0.3, path;
    for (let tries = 0; tries < 10; tries++, omega -= 0.08) {
      // Mean downstream advance per unit path length is about J0(omega); size the wavelength
      // so `waves` full wavelengths span the frame
      const j0 = 1 - omega ** 2 / 4 + omega ** 4 / 64 - omega ** 6 / 2304;
      const lam = (1.12 * W) / (waves * Math.max(0.2, j0));
      path = [];
      let x = -0.06 * W, y = 0, s = 0;
      const ds = 1.2;
      while (x < 1.06 * W && path.length < 6000) {
        const k = (TAU * s) / lam + phi;
        const vary = 1 + 0.12 * Math.sin(k * 0.37 + 1.3);          // bends differ a little in size
        const th = omega * vary * Math.sin(k) + omega ** 3 * (js * Math.cos(3 * k) - jf * Math.sin(3 * k));
        path.push({ x, y }); x += Math.cos(th) * ds; y += Math.sin(th) * ds; s += ds;
      }
      const ys = path.map(p => p.y);
      if (Math.max(...ys) - Math.min(...ys) < 0.6 * H) break;
    }
    const ys = path.map(p => p.y), ymin = Math.min(...ys), ymax = Math.max(...ys);
    const shift = H * (0.5 + (R() - 0.5) * 0.08) - (ymin + ymax) / 2;
    for (const p of path) p.y += shift;
    if (!down) path.reverse();                     // path runs upstream -> downstream
    const axis = (ymin + ymax) / 2 + shift, belt = (ymax - ymin) / 2 + 0.06 * H;
    const hills = Array.from({ length: 4 }, () => ({
      x: R() * W, y: R() < 0.5 ? R() * 0.12 * H : (0.88 + R() * 0.12) * H, s: (0.1 + R() * 0.1) * W, a: 0.1 + R() * 0.15
    }));
    const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    const z = (u, v) => {
      const x = u * W, y = v * H;
      let d2 = Infinity;
      for (let i = 0; i < path.length; i += 2) { const q = path[i], e = (q.x - x) ** 2 + (q.y - y) ** 2; if (e < d2) d2 = e; }
      const dc = Math.sqrt(d2) / H;                // distance to channel
      const da = Math.max(0, Math.abs(y - axis) - belt) / H;   // distance outside the meander belt
      let h = 0.16 + 0.6 * smooth(0, 0.28, da);                // floodplain, then valley walls
      h += 0.05 * smooth(0.02, 0.12, dc);                      // low banks along the channel
      h -= 0.16 * Math.exp(-(dc * dc) / (2 * 0.028 * 0.028));  // channel
      h += 0.12 * (down ? 1 - u : u);                          // downstream slope
      for (const k of hills) h += k.a * Math.exp(-((x - k.x) ** 2 + (y - k.y) ** 2) / (2 * k.s * k.s));
      return Math.min(1, Math.max(0, h));
    };
    const wph = [R() * TAU, R() * TAU];   // phases for the bank-width wobble
    return { z, path, wph };
  }

  // Elevation ramp: grayscale (red is kept for the scan line and TIN edges)
  function ramp(z) {
    const stops = [[0, [34, 34, 34]], [0.55, [120, 120, 120]], [1, [230, 230, 230]]];
    for (let i = 1; i < stops.length; i++) {
      if (z <= stops[i][0]) {
        const [z0, c0] = stops[i - 1], [z1, c1] = stops[i], f = (z - z0) / (z1 - z0);
        return c0.map((c, k) => c + (c1[k] - c) * f);
      }
    }
    return stops[stops.length - 1][1];
  }

  // Incremental Bowyer-Watson Delaunay
  function circum(a, b, c) {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
    const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
    const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { x, y, r2: (a.x - x) ** 2 + (a.y - y) ** 2 };
  }
  function tri(i, j, k) { return { v: [i, j, k], c: circum(pts[i], pts[j], pts[k]) }; }
  function insert(p) {
    const bad = [], keep = [];
    for (const t of tris) ((p.x - t.c.x) ** 2 + (p.y - t.c.y) ** 2 < t.c.r2 ? bad : keep).push(t);
    const edges = new Map();
    for (const t of bad) for (let e = 0; e < 3; e++) {
      const a = t.v[e], b = t.v[(e + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a;
      edges.has(key) ? edges.delete(key) : edges.set(key, [a, b]);
    }
    const pi = pts.indexOf(p);
    for (const [a, b] of edges.values()) keep.push(tri(a, b, pi));
    tris = keep;
  }
  const real = t => t.v[0] > 2 && t.v[1] > 2 && t.v[2] > 2;   // skip super-triangle

  function reset() {
    terrain = makeTerrain();
    const m = Math.max(W, H) * 10;
    pts = [{ x: -m, y: -m }, { x: W + m, y: -m }, { x: W / 2, y: H + m }];   // super-triangle
    tris = [tri(0, 1, 2)];
    // Corner and edge points so the TIN covers the whole frame
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) addPoint(u * W, v * H);
    inserted = 3;
    phase = 'scan'; t0 = clock(); scanY = 0;
  }
  function addPoint(x, y) {
    const z = terrain.z(x / W, y / H);
    pts.push({ x, y, z, born: clock() });
  }

  function shade(t) {
    const [a, b, c] = t.v.map(i => pts[i]);
    const ux = b.x - a.x, uy = b.y - a.y, uz = (b.z - a.z) * Z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = (c.z - a.z) * Z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const len = Math.hypot(nx, ny, nz) || 1;
    const lit = Math.max(0, (-nx * 0.55 - ny * 0.55 + nz * 0.63) / len);   // sun from the NW
    const col = ramp((a.z + b.z + c.z) / 3);
    const f = 0.25 + 0.95 * lit;
    return `rgb(${col.map(v => Math.min(255, v * f) | 0).join(',')})`;
  }

  function draw() {
    const now = clock();   // same clock as point birth times and t0
    const el = now - t0;
    ctx.fillStyle = '#0e0e0e';
    ctx.fillRect(0, 0, W, H);

    if (phase === 'scan') {
      // Scan line sweeps down; returns land just behind it
      scanY = Math.min(H, (el / 3800) * H);
      const want = Math.floor((scanY / H) * N) + 11;
      while (pts.length < want) addPoint(Math.random() * W, Math.max(0, scanY - Math.random() * 14));
      if (scanY >= H) { phase = 'mesh'; t0 = now; }
    } else if (phase === 'mesh') {
      const per = reduce ? N : 6;
      for (let k = 0; k < per && inserted < pts.length; k++) insert(pts[inserted++]);
      if (inserted >= pts.length) { phase = 'shade'; t0 = now; }
    } else if (phase === 'shade' && el > 1600) { phase = 'stream'; t0 = now; }
    else if (phase === 'stream' && el > 1800) { phase = 'hold'; t0 = now; }
    else if (phase === 'hold' && el > 3200) { phase = 'fade'; t0 = now; }
    else if (phase === 'fade' && el > 900) { reset(); }

    const fadeOut = phase === 'fade' ? 1 - Math.min(1, el / 900) : 1;
    ctx.globalAlpha = fadeOut;

    // Hillshaded triangles
    if (phase === 'shade' || phase === 'stream' || phase === 'hold' || phase === 'fade') {
      const a = phase === 'shade' ? Math.min(1, el / 1600) : 1;
      ctx.globalAlpha = a * fadeOut;
      for (const t of tris) if (real(t)) {
        const [p, q, r] = t.v.map(i => pts[i]);
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(r.x, r.y); ctx.closePath();
        ctx.fillStyle = shade(t); ctx.fill();
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.6; ctx.stroke();   // hide hairline seams
      }
      ctx.globalAlpha = fadeOut;
    }

    // TIN edges (fade back as the shading comes in)
    if (phase !== 'scan') {
      const ea = phase === 'mesh' ? 0.55 : phase === 'shade' ? 0.55 * (1 - Math.min(1, el / 1600)) + 0.12 : 0.12;
      ctx.strokeStyle = `rgba(200,22,22,${ea * fadeOut})`;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (const t of tris) if (real(t)) {
        const [p, q, r] = t.v.map(i => pts[i]);
        ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(r.x, r.y); ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // Stream banks: traced downstream along the channel as a translucent blue swath between
    // two bank lines
    if (phase === 'stream' || phase === 'hold' || phase === 'fade') {
      const path = terrain.path, hw0 = Math.max(3.5, 0.032 * H), [w1, w2] = terrain.wph;
      // Half-width wobbles smoothly along the stream (two mixed waves, roughly +/-45%)
      const hwAt = i => hw0 * (1 + 0.32 * Math.sin(i / 30 + w1) + 0.14 * Math.sin(i / 11 + w2));
      const prog = phase === 'stream' ? Math.min(1, el / 1800) : 1;
      const n = Math.max(2, Math.round((path.length - 1) * prog));
      const left = [], right = [];
      for (let i = 0; i <= n; i += 2) {
        const p = path[i], q = path[Math.min(path.length - 1, i + 2)], o = path[Math.max(0, i - 2)];
        let tx = q.x - o.x, ty = q.y - o.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const hw = hwAt(i);
        left.push([p.x - ty * hw, p.y + tx * hw]); right.push([p.x + ty * hw, p.y - tx * hw]);
      }
      const line = pts => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      line(left.concat(right.slice().reverse())); ctx.closePath();
      ctx.fillStyle = `rgba(74,163,255,${0.32 * fadeOut})`; ctx.fill();
      ctx.strokeStyle = `rgba(140,200,255,${0.95 * fadeOut})`; ctx.lineWidth = 1.1;
      line(left); ctx.stroke(); line(right); ctx.stroke();
    }

    // Lidar returns, colored by elevation; new ones flash
    if (phase === 'scan' || phase === 'mesh') {
      for (let i = 3; i < pts.length; i++) {
        const p = pts[i], age = now - p.born, c = ramp(p.z);
        const r = age < 300 ? 2.6 - Math.max(0, age) / 250 : 1.4;
        ctx.fillStyle = `rgb(${c.map(v => v | 0).join(',')})`;
        ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
      }
    }
    if (phase === 'scan') {
      const g = ctx.createLinearGradient(0, scanY - 18, 0, scanY);
      g.addColorStop(0, 'rgba(200,22,22,0)'); g.addColorStop(1, 'rgba(200,22,22,0.4)');
      ctx.fillStyle = g; ctx.fillRect(0, scanY - 18, W, 18);
      ctx.fillStyle = '#ff5a5a'; ctx.fillRect(0, scanY - 1, W, 1.5);
    }
    ctx.globalAlpha = 1;

    const nTri = tris.reduce((n, t) => n + real(t), 0);
    elStage.textContent = { scan: 'Scanning lidar', mesh: 'Building TIN', shade: 'Hillshading', stream: 'Delineating banks', hold: 'Stream banks delineated', fade: 'Stream banks delineated' }[phase];
    elPts.textContent = (pts.length - 3).toLocaleString();
    elTris.textContent = phase === 'scan' ? '0' : nTri.toLocaleString();

    if (fake !== null) return;
    if (!reduce || phase !== 'hold') requestAnimationFrame(draw);
  }

  resize();
  reset();
  if (fake !== null) {
    while (fake < at) { fake += 1000 / 60; draw(); }
    return;
  }
  window.addEventListener('resize', () => { resize(); reset(); });
  requestAnimationFrame(draw);
})();
