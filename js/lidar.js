// Sidebar demo: lidar scan -> Delaunay TIN -> hillshade, looping on a new random terrain.
(() => {
  const canvas = document.getElementById('lidar-demo');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const elStage = document.getElementById('lidar-stage');
  const elPts = document.getElementById('lidar-pts');
  const elTris = document.getElementById('lidar-tris');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const N = 260;           // lidar returns per cycle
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

  // Random terrain: a few gaussian hills plus a gentle tilt, normalized to 0..1
  function makeTerrain() {
    const hills = Array.from({ length: 6 }, () => ({
      x: Math.random(), y: Math.random(),
      s: 0.08 + Math.random() * 0.18, a: 0.4 + Math.random() * 0.8
    }));
    const tilt = Math.random() * Math.PI * 2;
    return (u, v) => {
      let z = 0.25 * (Math.cos(tilt) * u + Math.sin(tilt) * v);
      for (const h of hills) z += h.a * Math.exp(-((u - h.x) ** 2 + (v - h.y) ** 2) / (2 * h.s * h.s));
      return Math.min(1, Math.max(0, z / 1.6));
    };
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
    const z = terrain(x / W, y / H);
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
    } else if (phase === 'shade' && el > 1600) { phase = 'hold'; t0 = now; }
    else if (phase === 'hold' && el > 3200) { phase = 'fade'; t0 = now; }
    else if (phase === 'fade' && el > 900) { reset(); }

    const fadeOut = phase === 'fade' ? 1 - Math.min(1, el / 900) : 1;
    ctx.globalAlpha = fadeOut;

    // Hillshaded triangles
    if (phase === 'shade' || phase === 'hold' || phase === 'fade') {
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
    elStage.textContent = { scan: 'Scanning', mesh: 'Triangulating', shade: 'Hillshading', hold: 'Surface complete', fade: 'Surface complete' }[phase];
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
