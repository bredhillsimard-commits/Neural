/*
  Neural — the web piece (the image) of Neural Knitting (DART 441)

  The network is drawn as a knit chart: every cell on screen is one stitch.
  The geometry (cells, dendrites, axons) is grown from a fixed seed, so the
  same map can later be exported as the actual knit chart for the scarf.

  How a frame is built:
    bgLayer   far neurons, knitted in double-size stitches (pixel depth of field)
    fgLayer   the 8 main neurons, knitted in three bone tones; revealed row by
              row from the bottom on load, like casting on
    dyn       all electric-blue activity (signals, lit branches, glows, sparks, static)
              drawn at one pixel per stitch, then scaled up and masked into
              stitch cells so the light sits *in* the knit
    cursor    a small stitch reticle

  Public hooks (used by voice.js and converse.js):
    Neural.setVoice(level)        0..1 continuous excitation (listening / speaking)
    Neural.think(on)              fast racing signals while it composes a reply
    Neural.fireAt(xNorm, s)       fire the neuron nearest a horizontal position
    Neural.excite(level)          fire 1-3 random neurons
    Neural.stimulateAt(x, y, s)   fire the branch nearest a screen point
*/
(() => {
  'use strict';

  // ---------------------------------------------------------------- config
  const SEED = 441;
  const MAIN_COUNT = 8;
  const BG_COUNT = 16;
  const STITCH = 6;                 // CSS px per stitch at the reference scale
  const Y = '44,124,255';          // signal electric blue

  // the scarf is navy and cream (measured from photos of the finished piece):
  // the screen is knitted edge to edge in navy, the network in three creams
  const TONES = ['#8a8476', '#c9c0ae', '#eee7d5'];
  const TONE_BG = '#2a325c';                  // far layer: a lighter navy, like floats seen through
  const YARN_NAVY = '#1a2042';                // the background yarn
  const YARN_GAP = '#0d1125';                 // the shadow between stitches

  // palettes for the hidden organic render that gets read back into stitches
  const FG_PAL = {
    outline: 'rgba(10,6,10,0.85)',
    body: 'rgb(146,128,138)',
    hi: 'rgba(238,228,226,0.55)',
    soma: ['rgb(246,238,232)', 'rgb(158,138,147)', 'rgb(46,34,42)'],
  };
  const BG_PAL = {
    outline: null,
    body: 'rgb(86,72,82)',
    hi: 'rgba(160,145,150,0.35)',
    soma: ['rgb(176,160,160)', 'rgb(96,80,90)', 'rgb(34,26,32)'],
  };

  // ---------------------------------------------------------------- state
  const canvas = document.getElementById('net');
  const ctx = canvas.getContext('2d');
  const tickerEl = document.getElementById('ticker');
  const statsEl = document.getElementById('stats');
  const rootStyle = document.documentElement.style;

  let W = 0, H = 0, DPR = 1, S = 1;
  let C = STITCH, Cd = STITCH, gw = 1, gh = 1;     // stitch size (css / device px), grid size
  let rng = Math.random;
  let neurons = [], bgNeurons = [], synapses = [], mainBranches = [];
  let grid = [], CELL = 26, gridCols = 0, gridRows = 0;
  let fgLayer, bgLayer, backLayer, dyn, dctx, trail, tctx, up, uctx, cellMask;
  let impulses = [], sparks = [];
  const active = new Set();
  const hits = [];
  const mouse = { x: -1e4, y: -1e4, inside: false, lastMove: -1e9, ring: 0 };

  let signals = 0, bits = '';
  let activity = 0, reveal = 0;
  let now = 0, last = 0;
  let nextAmbient = 900, nextFlicker = 0, globalCool = 0, hudTimer = 0;
  let voice = 0, voiceAcc = 0;
  let thinking = false, thinkAcc = 0;

  // the visitors' faces, drifting through the network (never stored or sent anywhere)
  const PEOPLE_MAX = 6;                      // faces it holds on to; the oldest is let go
  const PEOPLE_FADE = 0.7;                   // each new face fades every older one by this much
  const FACE_MAX = 3;                        // drifting at once, in conversation
  const FACE_IDLE = 2;                       // ...and while nobody is talking to it
  const FACE_FADE = 1700;                    // ms to surface / to come apart
  const FACE_BLACK = '#121731';
  let people = [];                           // newest first: { grid, list, jaw, weight, canvases... }
  let faces = [];                            // copies currently in the network
  let facesOn = false, nextFaceAt = 0, added = 0;
  let mainAxons = [];
  const MOUTH_MAX = 3;                       // stitches the jaw can drop
  let mouth = 0, mouthOpen = 0;              // a voice level -> how open the mouths are
  let mouthWho = 0;                          // 0: Neural is speaking, every mouth moves; else only that person's
  let personIds = 0;

  // ---------------------------------------------------------------- utils
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const R = (a, b) => a + (b - a) * rng();             // seeded: the shape of the network
  const M = (a, b) => a + (b - a) * Math.random();     // live: behaviour over time
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function segDist(px, py, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = clamp(((px - a.x) * dx + (py - a.y) * dy) / l2, 0, 1);
    return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  function roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, r);
    else g.rect(x, y, w, h);
  }

  const glowSprite = (() => {
    const s = 128, c = makeCanvas(s, s), g = c.getContext('2d');
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(214,236,255,1)');
    grd.addColorStop(0.12, 'rgba(92,166,255,0.9)');
    grd.addColorStop(0.35, 'rgba(36,112,255,0.3)');
    grd.addColorStop(0.7, 'rgba(18,82,240,0.07)');
    grd.addColorStop(1, 'rgba(10,60,230,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    return c;
  })();

  // one knit stitch: a rounded cell with the "V" of the two loops pressed into it
  function makeStitch(s, tone, vDepth) {
    const c = makeCanvas(s, s), g = c.getContext('2d');
    const gap = Math.max(1, Math.round(s * 0.14));
    const x0 = gap / 2, w = s - gap;
    g.fillStyle = tone;
    roundRectPath(g, x0, x0, w, w, Math.max(0.5, s * 0.14));
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.09)';
    g.fillRect(x0, x0, w, w * 0.34);
    if (s >= 5) {
      g.strokeStyle = `rgba(0,0,0,${vDepth})`;
      g.lineWidth = Math.max(1, s * 0.12);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x0 + w * 0.16, x0 + w * 0.2);
      g.lineTo(s / 2, x0 + w * 0.84);
      g.lineTo(x0 + w * 0.84, x0 + w * 0.2);
      g.stroke();
    }
    return c;
  }

  // ---------------------------------------------------------------- generation
  function placePoints(count, x0, x1, y0, y1, tries) {
    const pts = [];
    for (let k = 0; k < count; k++) {
      let best = null, bestD = -1;
      for (let t = 0; t < tries; t++) {
        const p = { x: R(x0, x1) * W, y: R(y0, y1) * H };
        let d = Infinity;
        for (const q of pts) d = Math.min(d, dist(p, q));
        if (d > bestD) { bestD = d; best = p; }
      }
      pts.push(best);
    }
    return pts;
  }

  function newBranch(n, x, y, w, depth, parent, parentIdx, kind) {
    const b = { n, pts: [{ x, y }], ws: [w], depth, parent, parentIdx, kind, act: 0, cool: 0, children: [] };
    n.all.push(b);
    return b;
  }

  // dendrites: a smoothed random walk that tapers and occasionally forks
  function grow(n, x, y, ang, w0, len, depth, parent, parentIdx, kind) {
    const step = 4.5 * S * n.size;
    const steps = Math.max(2, Math.round(len / step));
    const wEnd = Math.max(0.35 * S, w0 * 0.22);
    const b = newBranch(n, x, y, w0, depth, parent, parentIdx, kind);
    let a = ang, curv = 0;
    for (let i = 1; i <= steps; i++) {
      curv = curv * 0.82 + (rng() - 0.5) * 0.16;
      a += curv;
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      const w = lerp(w0, wEnd, i / steps);
      b.pts.push({ x, y });
      b.ws.push(w);
      if (depth < 4 && i > 2 && i < steps - 2 && w > 0.5 * S && rng() < 0.085 + depth * 0.012) {
        const side = rng() < 0.5 ? -1 : 1;
        b.children.push(grow(n, x, y, a + side * R(0.35, 0.95), w * R(0.55, 0.8),
          (steps - i) * step * R(0.45, 0.85), depth + 1, b, i, kind));
      }
    }
    return b;
  }

  function makeNeuron(x, y, size, layer, i) {
    const n = {
      x, y, size, layer, i,
      r: R(14, 20) * S * size,
      blob: [], dendrites: [], axons: [], all: [],
      flash: 0, refract: 0, phase: R(0, 6.28),
    };
    for (let k = 0; k < 14; k++) n.blob.push(1 + (rng() - 0.5) * 0.45);
    const count = Math.floor(R(5, 8.99));
    const base = R(0, Math.PI * 2);
    for (let k = 0; k < count; k++) {
      const a = base + k * (Math.PI * 2 / count) + R(-0.35, 0.35);
      n.dendrites.push(grow(n, x + Math.cos(a) * n.r * 0.85, y + Math.sin(a) * n.r * 0.85,
        a, n.r * 0.5, R(120, 240) * S * size, 0, null, 0, 'dendrite'));
    }
    return n;
  }

  // axon: a long, gently wandering bezier from one soma to a dendrite of another
  function connect(src, tgt, bg) {
    let best = null, bestScore = Infinity;
    for (const b of tgt.all) {
      if (b.kind !== 'dendrite' || b.depth > 2) continue;
      for (let i = 2; i < b.pts.length; i += 2) {
        const p = b.pts[i];
        if (Math.hypot(p.x - tgt.x, p.y - tgt.y) < tgt.r * 2.5) continue;
        const score = Math.hypot(p.x - src.x, p.y - src.y) + R(0, 60) * S;
        if (score < bestScore) { bestScore = score; best = { b, i, p }; }
      }
    }
    if (!best) return;

    const p = best.p;
    const ang = Math.atan2(p.y - src.y, p.x - src.x);
    const sx = src.x + Math.cos(ang) * src.r * 0.9;
    const sy = src.y + Math.sin(ang) * src.r * 0.9;
    const dx = p.x - sx, dy = p.y - sy, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const ex = p.x - ux * 5 * S, ey = p.y - uy * 5 * S;          // synaptic cleft
    const bow1 = R(-0.3, 0.3) * len, bow2 = R(-0.3, 0.3) * len;
    const c1x = sx + dx * 0.33 + nx * bow1, c1y = sy + dy * 0.33 + ny * bow1;
    const c2x = sx + dx * 0.66 + nx * bow2, c2y = sy + dy * 0.66 + ny * bow2;
    const steps = Math.max(8, Math.round(len / (4 * S)));

    const ax = newBranch(src, sx, sy, 3 * S, 0, null, 0, 'axon');
    ax.pts.length = 0; ax.ws.length = 0;
    let wob = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, mt = 1 - t;
      wob = wob * 0.92 + R(-1, 1) * 1.1 * S;
      const env = Math.sin(t * Math.PI);
      ax.pts.push({
        x: mt * mt * mt * sx + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * ex + nx * wob * env,
        y: mt * mt * mt * sy + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * ey + ny * wob * env,
      });
      ax.ws.push(lerp(3 * S, 1.2 * S, t));
    }
    src.axons.push(ax);

    // terminal boutons fanning out at the synapse
    const prev = ax.pts[ax.pts.length - 2];
    const endA = Math.atan2(ey - prev.y, ex - prev.x);
    for (let k = 0; k < 3; k++) {
      ax.children.push(grow(src, ex, ey, endA + R(-1.1, 1.1), 1.1 * S, R(10, 22) * S, 4, ax, ax.pts.length - 1, 'terminal'));
    }

    const syn = { x: ex, y: ey, ax, tb: best.b, ti: best.i, src, tgt, flash: 0, bg };
    ax.syn = syn;
    if (!bg) synapses.push(syn);
  }

  function generate() {
    rng = mulberry32(SEED);
    neurons = []; bgNeurons = []; synapses = []; mainBranches = [];

    placePoints(MAIN_COUNT, 0.1, 0.9, 0.14, 0.86, 24)
      .forEach((p, i) => neurons.push(makeNeuron(p.x, p.y, R(0.85, 1.15), 'main', i)));

    const made = new Set();
    neurons.forEach((n) => {
      const near = neurons.filter((o) => o !== n).sort((a, b) => dist(n, a) - dist(n, b)).slice(0, 3);
      const want = rng() < 0.5 ? 2 : 1;
      let c = 0;
      for (const o of near) {
        if (c >= want) break;
        const key = n.i + '>' + o.i;
        if (made.has(key)) continue;
        made.add(key);
        connect(n, o, false);
        c++;
      }
    });

    placePoints(BG_COUNT, -0.05, 1.05, -0.05, 1.05, 10)
      .forEach((p) => bgNeurons.push(makeNeuron(p.x, p.y, R(0.6, 1.0), 'bg', -1)));
    bgNeurons.forEach((n) => {
      if (rng() < 0.6) {
        const o = bgNeurons.filter((q) => q !== n).sort((a, b) => dist(n, a) - dist(n, b))[0];
        if (o) connect(n, o, true);
      }
    });

    for (const n of neurons) for (const b of n.all) mainBranches.push(b);
    mainAxons = neurons.flatMap((n) => n.axons);
  }

  // spatial hash of every main segment, for hover hit-testing
  function buildGrid() {
    CELL = Math.max(16, 26 * S);
    gridCols = Math.ceil(W / CELL) + 1;
    gridRows = Math.ceil(H / CELL) + 1;
    grid = new Array(gridCols * gridRows);
    for (const b of mainBranches) {
      for (let i = 1; i < b.pts.length; i++) {
        const a = b.pts[i - 1], c = b.pts[i];
        const cx = (((a.x + c.x) / 2) / CELL) | 0;
        const cy = (((a.y + c.y) / 2) / CELL) | 0;
        if (cx < 0 || cy < 0 || cx >= gridCols || cy >= gridRows) continue;
        const k = cy * gridCols + cx;
        (grid[k] || (grid[k] = [])).push(b, i);
      }
    }
  }

  function query(x, y, rad) {
    hits.length = 0;
    const r = Math.ceil(rad / CELL);
    const cx = (x / CELL) | 0, cy = (y / CELL) | 0;
    for (let gy = cy - r; gy <= cy + r; gy++) {
      if (gy < 0 || gy >= gridRows) continue;
      for (let gx = cx - r; gx <= cx + r; gx++) {
        if (gx < 0 || gx >= gridCols) continue;
        const cell = grid[gy * gridCols + gx];
        if (!cell) continue;
        for (let j = 0; j < cell.length; j += 2) {
          const b = cell[j], i = cell[j + 1];
          const d = segDist(x, y, b.pts[i - 1], b.pts[i]);
          if (d < rad) hits.push(b, i, d);
        }
      }
    }
    return hits;
  }

  // ---------------------------------------------------------------- knitting the static layers
  // the organic render: segments batched by width into Path2Ds
  function strokeBranches(c, n, color, mult, add, offset, minW) {
    const buckets = new Map();
    for (const b of n.all) {
      const P = b.pts, ws = b.ws;
      for (let i = 1; i < P.length; i++) {
        const w = Math.max(ws[i] * mult + add, minW);
        if (w < 0.12) continue;
        const key = Math.max(1, Math.round(w * 4));
        let path = buckets.get(key);
        if (!path) { path = new Path2D(); buckets.set(key, path); }
        const o = offset * w;
        path.moveTo(P[i - 1].x + o, P[i - 1].y + o);
        path.lineTo(P[i].x + o, P[i].y + o);
      }
    }
    c.strokeStyle = color;
    for (const [key, path] of buckets) { c.lineWidth = key / 4; c.stroke(path); }
  }

  function drawSoma(c, n, pal) {
    const k = n.blob.length, pts = [];
    for (let j = 0; j < k; j++) {
      const a = (j / k) * Math.PI * 2;
      pts.push({ x: n.x + Math.cos(a) * n.r * n.blob[j], y: n.y + Math.sin(a) * n.r * n.blob[j] });
    }
    const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    c.beginPath();
    const m0 = mid(pts[k - 1], pts[0]);
    c.moveTo(m0.x, m0.y);
    for (let j = 0; j < k; j++) {
      const m = mid(pts[j], pts[(j + 1) % k]);
      c.quadraticCurveTo(pts[j].x, pts[j].y, m.x, m.y);
    }
    c.closePath();
    const g = c.createRadialGradient(n.x - n.r * 0.3, n.y - n.r * 0.35, n.r * 0.1, n.x, n.y, n.r * 1.3);
    g.addColorStop(0, pal.soma[0]);
    g.addColorStop(0.45, pal.soma[1]);
    g.addColorStop(1, pal.soma[2]);
    c.fillStyle = g;
    c.fill();
    if (pal.outline) { c.strokeStyle = pal.outline; c.lineWidth = 1.2 * S; c.stroke(); }
    c.fillStyle = 'rgba(40,26,34,0.3)';
    c.beginPath();
    c.ellipse(n.x + n.r * 0.12, n.y + n.r * 0.1, n.r * 0.38, n.r * 0.3, 0.4, 0, Math.PI * 2);
    c.fill();
  }

  function drawNeuron(c, n, pal, minW) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (pal.outline) strokeBranches(c, n, pal.outline, 1, 1.3 * S, 0, minW);
    strokeBranches(c, n, pal.body, 1, 0, 0, minW);
    strokeBranches(c, n, pal.hi, 0.35, 0, -0.35, 0);
    drawSoma(c, n, pal);
  }

  // draw the organic network at one pixel per stitch, then read each pixel back
  // as a stitch: empty, or one of the bone tones by brightness
  function knit(list, pal, cellCss, cellDev, sprites, minW, alphaMin) {
    const cw = Math.ceil(W / cellCss), ch = Math.ceil(H / cellCss);
    const low = makeCanvas(cw, ch);
    const g = low.getContext('2d', { willReadFrequently: true });
    g.setTransform(1 / cellCss, 0, 0, 1 / cellCss, 0, 0);
    for (const n of list) drawNeuron(g, n, pal, minW);
    const data = g.getImageData(0, 0, cw, ch).data;

    const out = makeCanvas(cw * cellDev, ch * cellDev);
    const o = out.getContext('2d');
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const k = (y * cw + x) * 4;
        if (data[k + 3] < alphaMin) continue;
        const l = 0.3 * data[k] + 0.59 * data[k + 1] + 0.11 * data[k + 2];
        if (l < 45) continue;                                   // outline: leave the stitch dark
        const s = sprites.length === 1 ? sprites[0] : sprites[l < 120 ? 0 : l < 185 ? 1 : 2];
        o.drawImage(s, x * cellDev, y * cellDev);
      }
    }
    return out;
  }

  function renderStatic() {
    const fgSprites = TONES.map((t) => makeStitch(Cd, t, 0.2));
    fgLayer = knit(neurons, FG_PAL, C, Cd, fgSprites, C * 0.9, 100);
    // far layer: coarse stitches, only where the branches are solid, so it reads as distance, not fog
    bgLayer = knit(bgNeurons, BG_PAL, C * 2, Cd * 2, [makeStitch(Cd * 2, TONE_BG, 0.3)], C * 0.6, 170);

    const m = makeCanvas(Cd, Cd), g = m.getContext('2d');
    const gap = Math.max(1, Math.round(Cd * 0.14));
    g.fillStyle = '#fff';
    roundRectPath(g, gap / 2, gap / 2, Cd - gap, Cd - gap, Math.max(0.5, Cd * 0.14));
    g.fill();
    cellMask = uctx.createPattern(m, 'repeat');

    // the navy ground: every cell a stitch, darker toward the edges
    backLayer = makeCanvas(canvas.width, canvas.height);
    const b = backLayer.getContext('2d');
    b.fillStyle = YARN_GAP;
    b.fillRect(0, 0, backLayer.width, backLayer.height);
    b.fillStyle = b.createPattern(makeStitch(Cd, YARN_NAVY, 0.3), 'repeat');
    b.fillRect(0, 0, backLayer.width, backLayer.height);
    const vw = backLayer.width, vh = backLayer.height;
    const v = b.createRadialGradient(vw * 0.6, vh * 0.58, 0, vw * 0.6, vh * 0.58, Math.hypot(vw, vh) * 0.62);
    v.addColorStop(0, 'rgba(6,8,20,0)');
    v.addColorStop(0.55, 'rgba(6,8,20,0.18)');
    v.addColorStop(1, 'rgba(6,8,20,0.62)');
    b.fillStyle = v;
    b.fillRect(0, 0, vw, vh);
    gScratch = makeCanvas(canvas.width, canvas.height);
  }

  // ---------------------------------------------------------------- faces
  // Everyone who lets it take their picture is kept: the newest face is whole,
  // and each face before it fades a little more every time someone new is
  // added, dropping stitches and light until it is gone. The faces drift through
  // the network behind the branches: each one surfaces stitch by stitch from the
  // centre out, crawls slowly along an axon, then comes apart into blue stitches.

  // stitch everything a face needs to be drawn: whole, or speaking (jaw dropped)
  function analyseFace(grid) {
    const { cols, rows, cells } = grid;
    const list = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const v = cells[y * cols + x];
        if (!v) continue;
        const dx = (x + 0.5) / cols - 0.5, dy = (y + 0.5) / rows - 0.5;
        list.push({ x, y, v, d: Math.hypot(dx, dy * 0.85) * 1.5, wear: Math.random() });   // d: 0 at the centre, ~1 at the rim
      }
    }
    // find the mouth: the darkest band across the middle of the lower face
    const cx0 = Math.round(cols * 0.36), cx1 = Math.round(cols * 0.64);
    let mouthRow = Math.round(rows * 0.72), darkest = Infinity;
    for (let y = Math.round(rows * 0.62); y <= Math.round(rows * 0.86); y++) {
      let s = 0, n = 0;
      for (let x = cx0; x <= cx1; x++) { const v = cells[y * cols + x]; if (v) { s += v; n++; } }
      if (n >= (cx1 - cx0) * 0.6 && s / n < darkest) { darkest = s / n; mouthRow = y; }
    }
    // ...and how wide it runs
    let mx0 = Math.floor(cols / 2), mx1 = mx0;
    const dark = (x) => { const v = cells[mouthRow * cols + x]; return v && v <= 2; };
    while (mx0 > 1 && dark(mx0 - 1)) mx0--;
    while (mx1 < cols - 2 && dark(mx1 + 1)) mx1++;
    const mid = Math.round((mx0 + mx1) / 2);
    const half = Math.max(Math.round(cols * 0.13), Math.round((mx1 - mx0) / 2) + 1);
    const jaw = { x0: Math.max(0, mid - half - 1), x1: Math.min(cols - 1, mid + half + 1), y0: mouthRow + 1 };
    const gapCols = [];
    for (let x = jaw.x0 + 1; x < jaw.x1; x++) if (cells[jaw.y0 * cols + x]) gapCols.push(x);
    return { id: ++personIds, grid, cols, rows, list, jaw, gapCols, weight: 1, keep: 1, baked: -1 };
  }

  // (re)draw a person's canvases at their current wear: a faded face has lost stitches
  function bakePerson(p) {
    if (p.baked === p.keep && p.Cd === Cd) return;
    const { cols, rows, list, jaw } = p;
    const sprites = faceSprites();
    const inJaw = (c) => c.x >= jaw.x0 && c.x <= jaw.x1 && c.y >= jaw.y0;
    const canvas = makeCanvas(cols * Cd, rows * Cd), g = canvas.getContext('2d');
    const upper = makeCanvas(cols * Cd, rows * Cd), ug = upper.getContext('2d');
    const lower = makeCanvas(cols * Cd, rows * Cd), lg = lower.getContext('2d');
    const glow = makeCanvas(cols, rows), gg = glow.getContext('2d');
    const glowAlpha = [0, 0, 0.3, 0.6, 1];
    for (const c of list) {
      c.on = c.wear < p.keep;
      if (!c.on) continue;
      const s = sprites[c.v];
      g.drawImage(s, c.x * Cd, c.y * Cd);
      (inJaw(c) ? lg : ug).drawImage(s, c.x * Cd, c.y * Cd);
      if (glowAlpha[c.v]) { gg.fillStyle = `rgba(${Y},${glowAlpha[c.v]})`; gg.fillRect(c.x, c.y, 1, 1); }
    }
    Object.assign(p, { sprites, canvas, upper, lower, glow, baked: p.keep, Cd });
  }

  let spriteCache = null;
  function faceSprites() {
    if (!spriteCache || spriteCache.Cd !== Cd) {
      spriteCache = [null, makeStitch(Cd, FACE_BLACK, 0.3), ...TONES.map((t) => makeStitch(Cd, t, 0.2))];
      spriteCache.Cd = Cd;
    }
    return spriteCache;
  }

  // newest first: weights 1, 0.7, 0.49, ... ; past the last one, a face is gone
  function reweigh() {
    people.forEach((p, i) => {
      p.weight = Math.pow(PEOPLE_FADE, i);
      p.keep = 0.3 + 0.7 * p.weight;              // the share of its stitches it still has
      bakePerson(p);
    });
  }

  function buildFaceAssets() {          // after a resize: stitches changed size
    spriteCache = null;
    faces = [];
    people.forEach(bakePerson);
  }

  function addPerson(grid) {
    people.unshift(analyseFace(grid));
    for (const gone of people.splice(PEOPLE_MAX)) {
      for (const f of faces) if (f.p === gone) f.life = Math.min(f.life, now - f.born + FACE_FADE);
    }
    reweigh();
    return ++added;                             // the how-manyth face this is
  }

  // the mouth opens with Neural's voice: the jaw drops, the gap is dark stitches
  function drawFaceSpeaking(p, ox, oy, k) {
    const j = p.jaw;
    ctx.drawImage(p.upper, ox, oy);
    for (let r = 0; r < k; r++) {
      for (const x of p.gapCols) ctx.drawImage(p.sprites[1], ox + x * Cd, oy + (j.y0 + r) * Cd);
    }
    ctx.drawImage(p.lower, ox, oy + k * Cd);
  }

  function axonLength(ax) {
    if (!ax.cum) {
      ax.cum = [0];
      for (let i = 1; i < ax.pts.length; i++) ax.cum.push(ax.cum[i - 1] + dist(ax.pts[i - 1], ax.pts[i]));
    }
    return ax.cum[ax.cum.length - 1];
  }

  function pointOn(ax, f) {
    const L = axonLength(ax) * clamp(f, 0, 1), cum = ax.cum;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < L) i++;
    const a = ax.pts[i - 1], b = ax.pts[i];
    const t = (L - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), ang: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  // newer faces surface more often; a face already drifting is less likely to come twice
  function pickPerson() {
    let total = 0;
    const w = people.map((p) => {
      const out = faces.some((f) => f.p === p) ? 0.25 : 1;
      const v = p.weight * out;
      total += v;
      return v;
    });
    let r = Math.random() * total;
    for (let i = 0; i < people.length; i++) { r -= w[i]; if (r <= 0) return people[i]; }
    return people[0];
  }

  // keep faces apart: try a few axons and take the one furthest from the faces already out
  function pickAxon() {
    let best = null, bestD = -1;
    for (let k = 0; k < 5; k++) {
      const ax = pick(mainAxons);
      const m = pointOn(ax, 0.5);
      let d = Infinity;
      for (const f of faces) d = Math.min(d, Math.hypot(m.x - (f.gx + f.p.cols / 2) * C, m.y - (f.gy + f.p.rows / 2) * C));
      if (d > bestD) { bestD = d; best = ax; }
    }
    return best;
  }

  function spawnFace(opts) {
    if (!people.length || !mainAxons.length) return;
    opts = opts || {};
    const p = opts.p || pickPerson();
    const ax = pickAxon();
    const s0 = M(0.12, 0.35), s1 = M(0.6, 0.88);
    const forward = Math.random() < 0.5;
    // every stitch gets its own moment to appear: centre first, ragged at the edge
    const order = new Float32Array(p.list.length);
    p.list.forEach((c, i) => { order[i] = clamp(c.d * 0.72 + Math.random() * 0.3, 0, 0.999); });
    faces.push({
      p, ax, from: forward ? s0 : s1, to: forward ? s1 : s0,
      born: now, life: opts.life || M(8000, 12500), order,
      sway: M(8, 22) * S, phase: M(0, 6.28), gx: 0, gy: 0, presence: 0,
    });
  }

  function updateFaces() {
    if (!people.length) return;
    // how far the mouths are open, in stitches: quick to open, quick to close
    const target = clamp((mouth - 0.35) / 0.45, 0, 1) * MOUTH_MAX;
    mouthOpen += (target - mouthOpen) * (target > mouthOpen ? 0.6 : 0.4);
    // in conversation the faces crowd in; alone, the network keeps a face or two drifting
    const most = facesOn ? Math.min(FACE_MAX, people.length + 1) : FACE_IDLE;
    if (now > nextFaceAt) {
      if (faces.length < most) spawnFace();
      nextFaceAt = now + (facesOn ? M(2600, 6000) * (1 - 0.45 * voice) : M(5000, 10000));   // voices draw them out more often
    }
    for (let k = faces.length - 1; k >= 0; k--) {
      const f = faces[k];
      const age = now - f.born;
      if (age >= f.life) { faces.splice(k, 1); continue; }
      f.presence = Math.min(clamp(age / FACE_FADE, 0, 1), clamp((f.life - age) / FACE_FADE, 0, 1));
      const u = age / f.life, e = u * u * (3 - 2 * u);
      const pt = pointOn(f.ax, lerp(f.from, f.to, e));
      const sway = Math.sin(age / 1700 + f.phase) * f.sway;
      const cx = pt.x - Math.sin(pt.ang) * sway, cy = pt.y + Math.cos(pt.ang) * sway;
      // it moves stitch by stitch, and never slides off the screen
      f.gx = clamp(Math.round(cx / C - f.p.cols / 2), 1, Math.max(1, gw - f.p.cols - 1));
      f.gy = clamp(Math.round(cy / C - f.p.rows / 2), 1, Math.max(1, gh - f.p.rows - 1));
    }
  }

  function drawFaces() {
    // oldest first, so the newest face is on top where two cross
    const order = faces.slice().sort((a, b) => a.p.weight - b.p.weight);
    for (const f of order) {
      const p = f.p;
      const ox = f.gx * Cd, oy = f.gy * Cd;
      ctx.globalAlpha = 0.94 * (0.3 + 0.7 * p.weight);
      if (f.presence >= 1) {
        const k = mouthWho && mouthWho !== p.id ? 0 : Math.round(mouthOpen);
        if (k > 0) drawFaceSpeaking(p, ox, oy, k);
        else ctx.drawImage(p.canvas, ox, oy);
        continue;
      }
      const L = p.list, sp = p.sprites;
      for (let i = 0; i < L.length; i++) {
        if (L[i].on && f.order[i] < f.presence) ctx.drawImage(sp[L[i].v], ox + L[i].x * Cd, oy + L[i].y * Cd);
      }
    }
    ctx.globalAlpha = 1;
  }

  // in the activity layer: the edge where stitches arrive or come apart burns
  // blue, and the faces warm faintly while anyone is speaking
  function drawFaceGlow() {
    if (!faces.length) return;
    dctx.imageSmoothingEnabled = false;            // the glow is already one pixel per stitch
    for (const f of faces) {
      const p = f.p, L = p.list;
      if (f.presence < 1) {
        dctx.fillStyle = `rgba(${Y},${0.85 * (0.4 + 0.6 * p.weight)})`;
        for (let i = 0; i < L.length; i++) {
          const o = f.order[i];
          if (L[i].on && o < f.presence && o > f.presence - 0.08) dctx.fillRect((f.gx + L[i].x) * C, (f.gy + L[i].y) * C, C, C);
        }
      }
      const a = f.presence * voice * 0.35 * p.weight;
      if (a > 0.02) {
        dctx.globalAlpha = a;
        dctx.drawImage(p.glow, f.gx * C, f.gy * C, p.cols * C, p.rows * C);
        dctx.globalAlpha = 1;
      }
    }
    dctx.imageSmoothingEnabled = true;
  }

  // ---------------------------------------------------------------- signalling
  function bit(v) { bits = (bits + v).slice(-64); }

  function spawn(pts, opts) {
    if (pts.length < 2) { if (opts.onEnd) opts.onEnd(); return; }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    impulses.push({
      pts, cum, total: cum[cum.length - 1], d: 0, i: 0,
      x: pts[0][0], y: pts[0][1],
      speed: opts.speed, size: opts.size || 1, onEnd: opts.onEnd,
    });
  }

  // from a point on a dendrite, back through its parents, into the soma
  function pathToSoma(b, idx) {
    const n = b.n, out = [];
    while (b) {
      for (let k = idx; k >= 0; k--) out.push([b.pts[k].x, b.pts[k].y, b]);
      idx = b.parentIdx;
      b = b.parent;
    }
    out.push([n.x, n.y, null]);
    return out;
  }

  function randomTip(n) {
    let b = pick(n.dendrites);
    while (b.children.length && Math.random() < 0.75) b = pick(b.children);
    return [b, b.pts.length - 1];
  }

  function sendAxon(ax, strength, from) {
    const pts = [];
    for (let k = from || 0; k < ax.pts.length; k++) pts.push([ax.pts[k].x, ax.pts[k].y, ax]);
    spawn(pts, { speed: M(330, 430) * S, size: 1, onEnd: () => crossSynapse(ax.syn, strength) });
  }

  function crossSynapse(syn, strength) {
    if (!syn) return;
    syn.flash = 1;
    for (const t of syn.ax.children) { t.act = 1; active.add(t); }
    if (syn.bg) return;
    if (Math.random() < 0.45 + 0.45 * strength) {
      spawn(pathToSoma(syn.tb, syn.ti), {
        speed: M(240, 320) * S, size: 0.85,
        onEnd: () => fire(syn.tgt, strength * 0.8),
      });
    } else {
      bit(0);                       // the signal failed to cross
    }
  }

  function fire(n, strength) {
    if (now < n.refract) { bit(0); return; }
    n.refract = now + 1200 * (1 - 0.55 * voice);       // a voice lets cells fire again sooner
    n.flash = 1;
    signals++;
    bit(1);
    const k = 2 + ((Math.random() * 3) | 0);          // the cell lights its own branches...
    for (let j = 0; j < k; j++) {
      const [b, i] = randomTip(n);
      spawn(pathToSoma(b, i).reverse(), { speed: M(180, 280) * S, size: 0.55 });
    }
    for (const ax of n.axons) sendAxon(ax, strength, 0);   // ...and passes it on
  }

  function stimulate(b, i, strength) {
    if (b.kind === 'axon') sendAxon(b, strength, i);
    else if (b.kind === 'terminal') crossSynapse(b.parent.syn, strength);
    else spawn(pathToSoma(b, i), { speed: M(260, 340) * S, size: 0.9, onEnd: () => fire(b.n, strength) });
  }

  function burst(x, y, count) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2, v = M(30, 120) * S;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: M(1.6, 3) });
    }
  }

  function nearest(x, y, rad) {
    query(x, y, rad);
    let best = null;
    for (let j = 0; j < hits.length; j += 3) {
      if (!best || hits[j + 2] < best.d) best = { b: hits[j], i: hits[j + 1], d: hits[j + 2] };
    }
    return best;
  }

  // ---------------------------------------------------------------- behaviour
  function hover() {
    if (!mouse.inside) return;
    const rad = 38 * S;
    query(mouse.x, mouse.y, rad);
    let bb = null, bi = 0, bd = Infinity;
    for (let j = 0; j < hits.length; j += 3) {
      const b = hits[j], i = hits[j + 1], d = hits[j + 2];
      const v = 0.7 * (1 - d / rad);
      if (b.act < v) { b.act = v; active.add(b); }
      if (d < bd) { bd = d; bb = b; bi = i; }
    }
    if (bb && bd < 18 * S && now - mouse.lastMove < 150 && now > bb.cool && now > globalCool) {
      bb.cool = now + 450;
      globalCool = now + 70;
      stimulate(bb, bi, 0.9);
      burst(mouse.x, mouse.y, 5);
      mouse.ring = 1;
    }
  }

  function ambient(dt) {
    const quiet = 1 - 0.75 * voice;            // a voice makes the whole network restless
    if (now > nextAmbient) {
      nextAmbient = now + M(1100, 2800) * quiet;
      if (Math.random() < 0.65) {
        fire(pick(neurons), M(0.5, 0.8));
      } else {
        const n = pick(neurons);
        const [b, i] = randomTip(n);
        spawn(pathToSoma(b, i), { speed: M(200, 280) * S, size: 0.8, onEnd: () => fire(n, 0.6) });
      }
    }
    if (now > nextFlicker) {
      nextFlicker = now + M(250, 700) * quiet;
      pick(bgNeurons).flash = 1;
    }
    // while there's a voice, signals pour along the dendrites and branches crackle
    if (voice > 0.06) {
      voiceAcc += voice * 34 * dt;
      while (voiceAcc >= 1) {
        voiceAcc -= 1;
        const [b, i] = randomTip(pick(neurons));
        const path = pathToSoma(b, i);
        spawn(Math.random() < 0.7 ? path : path.reverse(), { speed: M(300, 460) * S, size: M(0.5, 0.85) });
      }
      const rate = voice * voice * 2.2;                       // branches per frame
      const flares = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
      for (let k = 0; k < flares; k++) {
        const b = pick(mainBranches);
        const a = 0.35 + 0.55 * voice;
        if (b.act < a) { b.act = a; active.add(b); }
      }
    } else {
      voiceAcc = 0;
    }
    // composing a reply: small, fast signals race in every direction
    if (thinking) {
      thinkAcc += 28 * dt;
      while (thinkAcc >= 1) {
        thinkAcc -= 1;
        const [b, i] = randomTip(pick(neurons));
        const path = pathToSoma(b, i);
        spawn(Math.random() < 0.5 ? path : path.reverse(), { speed: M(520, 780) * S, size: M(0.35, 0.55) });
      }
      if (Math.random() < 4 * dt) {
        const n = pick(neurons);
        n.flash = Math.max(n.flash, 0.4);
      }
    } else {
      thinkAcc = 0;
    }
  }

  // ---------------------------------------------------------------- dynamic layer (dctx: 1 px = 1 stitch)
  function drawStatic() {
    // the "sparse static" between the cells, from the proposal
    const level = Math.max(voice, thinking ? 0.7 : 0, activity * 0.5);
    const count = 8 + Math.round(46 * level);
    for (let k = 0; k < count; k++) {
      const x = ((Math.random() * gw) | 0) * C, y = ((Math.random() * gh) | 0) * C;
      dctx.fillStyle = Math.random() < 0.18
        ? `rgba(${Y},${M(0.15, 0.4)})`
        : `rgba(233,225,214,${M(0.05, 0.22)})`;
      dctx.fillRect(x, y, C, C);
    }
  }

  function drawBgFlicker(dt) {
    const k = Math.pow(0.06, dt);
    for (const n of bgNeurons) {
      if (n.flash < 0.01) continue;
      const r = n.r * 5;
      dctx.globalAlpha = 0.18 * n.flash;
      dctx.drawImage(glowSprite, n.x - r, n.y - r, r * 2, r * 2);
      n.flash *= k;
    }
    dctx.globalAlpha = 1;
  }

  function drawSomaGlow(dt) {
    const k = Math.pow(0.08, dt);
    for (const n of neurons) {
      const idle = 0.08 + 0.05 * Math.sin(now / 1250 + n.phase) + 0.5 * voice;
      let r = n.r * 3;
      dctx.globalAlpha = idle;
      dctx.drawImage(glowSprite, n.x - r, n.y - r, r * 2, r * 2);
      if (n.flash > 0.01) {
        r = n.r * (2.6 + 5 * n.flash);
        dctx.globalAlpha = n.flash;
        dctx.drawImage(glowSprite, n.x - r, n.y - r, r * 2, r * 2);
        n.flash *= k;
      }
    }
    dctx.globalAlpha = 1;
  }

  function drawActive(dt) {
    const decay = Math.pow(0.04, dt);
    dctx.lineCap = 'round';
    dctx.lineJoin = 'round';
    for (const b of active) {
      const a = b.act, P = b.pts;
      const w = (b.ws[0] + b.ws[b.ws.length - 1]) / 2;
      dctx.beginPath();
      dctx.moveTo(P[0].x, P[0].y);
      for (let i = 1; i < P.length; i++) dctx.lineTo(P[i].x, P[i].y);
      dctx.strokeStyle = `rgba(${Y},${a * 0.13})`;
      dctx.lineWidth = Math.max(C * 2.4, w * 2 + 6 * S);
      dctx.stroke();
      dctx.strokeStyle = `rgba(${Y},${a * 0.85})`;
      dctx.lineWidth = Math.max(C * 0.95, w * 0.65);
      dctx.stroke();
      b.act *= decay;
      if (b.act < 0.02) { b.act = 0; active.delete(b); }
    }
  }

  function updateImpulses(dt) {
    // fade the trail layer toward transparent
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.globalCompositeOperation = 'destination-out';
    tctx.fillStyle = `rgba(0,0,0,${1 - Math.pow(0.004, dt)})`;
    tctx.fillRect(0, 0, trail.width, trail.height);
    tctx.globalCompositeOperation = 'lighter';
    tctx.setTransform(1 / C, 0, 0, 1 / C, 0, 0);
    tctx.lineCap = 'round';

    for (let k = impulses.length - 1; k >= 0; k--) {
      const m = impulses[k];
      if (!m) continue;
      m.d += m.speed * dt;
      const P = m.pts, Cm = m.cum;
      while (m.i < P.length - 2 && Cm[m.i + 1] <= m.d) {
        m.i++;
        const b = P[m.i][2];
        if (b && b.act < 0.5) { b.act = 0.5; active.add(b); }
      }
      const seg = Cm[m.i + 1] - Cm[m.i] || 1;
      const t = clamp((m.d - Cm[m.i]) / seg, 0, 1);
      const x = lerp(P[m.i][0], P[m.i + 1][0], t);
      const y = lerp(P[m.i][1], P[m.i + 1][1], t);

      tctx.strokeStyle = `rgba(${Y},0.85)`;
      tctx.lineWidth = C * 0.95;
      tctx.beginPath();
      tctx.moveTo(m.x, m.y);
      tctx.lineTo(x, y);
      tctx.stroke();
      m.x = x; m.y = y;

      const r = Math.max(C * 1.7, 12 * S * m.size);
      dctx.drawImage(glowSprite, x - r, y - r, r * 2, r * 2);

      if (m.d >= m.total) {
        impulses.splice(k, 1);
        if (m.onEnd) m.onEnd();
      }
    }
  }

  function drawSynapses(dt) {
    const k = Math.pow(0.05, dt);
    for (const s of synapses) {
      let r = Math.max(C * 1.3, 6 * S);
      dctx.globalAlpha = 0.4;
      dctx.drawImage(glowSprite, s.x - r, s.y - r, r * 2, r * 2);
      if (s.flash > 0.01) {
        r = Math.max(C * 2.5, 14 * S) * (1 + s.flash);
        dctx.globalAlpha = s.flash;
        dctx.drawImage(glowSprite, s.x - r, s.y - r, r * 2, r * 2);
        s.flash *= k;
      }
    }
    dctx.globalAlpha = 1;
  }

  function drawSparks(dt) {
    for (let k = sparks.length - 1; k >= 0; k--) {
      const s = sparks[k];
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.vx *= 0.92; s.vy *= 0.92;
      s.life -= s.decay * dt;
      if (s.life <= 0) { sparks.splice(k, 1); continue; }
      dctx.fillStyle = `rgba(${Y},${s.life})`;
      dctx.fillRect(Math.floor(s.x / C) * C, Math.floor(s.y / C) * C, C, C);
    }
  }

  // ---------------------------------------------------------------- overlay
  function drawCursor(dt) {
    if (!mouse.inside) return;
    const cx = Math.floor(mouse.x / C), cy = Math.floor(mouse.y / C);
    const r = 1 + Math.round(mouse.ring * 2);
    const gap = Math.max(1, Math.round(Cd * 0.14));
    const s = Cd - gap, o = gap / 2;
    ctx.fillStyle = `rgba(${Y},${0.4 + 0.5 * mouse.ring})`;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (Math.abs(dx) === r && Math.abs(dy) === r) continue;      // open corners
        ctx.fillRect((cx + dx) * Cd + o, (cy + dy) * Cd + o, s, s);
      }
    }
    ctx.fillStyle = `rgba(${Y},0.95)`;
    ctx.fillRect(cx * Cd + o, cy * Cd + o, s, s);
    mouse.ring *= Math.pow(0.02, dt);
  }

  function hud(dt) {
    activity = lerp(activity, Math.max(clamp(impulses.length / 14, 0, 1), voice), 1 - Math.pow(0.1, dt));
    hudTimer -= dt;
    if (hudTimer > 0) return;
    hudTimer = 0.2;
    statsEl.textContent = `signals ${String(signals).padStart(6, '0')} · ${neurons.length} nodes · ${synapses.length} synapses`;
    tickerEl.textContent = bits;
    rootStyle.setProperty('--activity', activity.toFixed(3));
  }

  // ---------------------------------------------------------------- glitches
  // The loom sometimes misfires, and the scarf is not perfect; neither is this.
  // Rare, brief, and in the language of knitting: a carriage slip (rows jump
  // sideways), a skipped needle (a row knits as bare navy), a float error (a
  // patch knits in the other yarn), a ladder (a dropped stitch runs down a
  // column, then is picked up), a frame that hangs, a title
  // that tears. More often while it is thinking. ?glitch=off turns them off.
  const GLITCH_ON = new URLSearchParams(location.search).get('glitch') !== 'off';
  const GLITCH_GAP = [1950, 6450];            // ms between misfires
  const CREAM = '236,229,211';
  let glitches = [], nextGlitch = 5000, hangUntil = 0, gScratch = null;
  const titleEl = document.querySelector('.title');

  function pickWeighted(list) {
    let r = Math.random() * list.reduce((a, [, w]) => a + w, 0);
    for (const [k, w] of list) { if ((r -= w) < 0) return k; }
    return list[0][0];
  }

  function spawnGlitch(kind) {
    const k = kind || pickWeighted([['slip', 34], ['skip', 14], ['flip', 14], ['ladder', 14], ['hang', 10], ['title', 7]]);
    const row = () => (Math.random() * gh) | 0, col = () => (Math.random() * gw) | 0;
    if (k === 'slip') {
      const n = Math.random() < 0.3 ? 2 + ((Math.random() * 3) | 0) : 1;    // sometimes a stutter
      for (let i = 0; i < n; i++) {
        glitches.push({ k, t0: now + i * M(40, 140), life: M(70, 320), y: row(), h: 1 + ((Math.random() * 9) | 0),
          dx: (Math.random() < 0.5 ? -1 : 1) * (1 + ((Math.random() * 14) | 0)) });
      }
    } else if (k === 'skip') {
      const n = 1 + ((Math.random() * 3) | 0), y = row(), full = Math.random() < 0.5;
      for (let i = 0; i < n; i++) {
        const w = full ? gw : 8 + ((Math.random() * gw * 0.4) | 0);
        glitches.push({ k, t0: now, life: M(60, 240), y: y + i * (2 + ((Math.random() * 6) | 0)), x0: full ? 0 : col(), w });
      }
    } else if (k === 'flip') {
      glitches.push({ k, t0: now, life: M(90, 520), x: col(), y: row(), w: 3 + ((Math.random() * 18) | 0), h: 2 + ((Math.random() * 8) | 0) });
    } else if (k === 'ladder') {
      glitches.push({ k, t0: now, life: M(3500, 7500), x: col(), y: (Math.random() * gh * 0.6) | 0, speed: M(6, 22), max: (gh * M(0.15, 0.45)) | 0 });
    } else if (k === 'thread') {
      glitches.push({ k, t0: now, life: M(4000, 9000), x: Math.random() * canvas.width, y: Math.random() * canvas.height * 0.7,
        len: M(80, 260) * DPR, seed: Math.random() * 10 });
    } else if (k === 'hang') {
      hangUntil = now + M(140, 650);
    } else if (k === 'title' && titleEl) {
      titleEl.style.setProperty('--gx', `${(Math.random() < 0.5 ? -1 : 1) * M(4, 18)}px`);
      titleEl.classList.add('is-glitch');
      setTimeout(() => titleEl.classList.remove('is-glitch'), M(90, 280));
    }
  }

  function drawGlitches() {
    if (!GLITCH_ON) return;
    if (reveal >= 1 && now >= nextGlitch) {
      spawnGlitch();
      nextGlitch = now + M(GLITCH_GAP[0], GLITCH_GAP[1]) * (thinking ? 0.45 : 1);
    }
    glitches = glitches.filter((g) => now < g.t0 + g.life);
    if (!glitches.length) return;
    const Wd = canvas.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const g of glitches) {
      if (now < g.t0) continue;
      const p = (now - g.t0) / g.life;
      if (g.k === 'slip') {
        const y = g.y * Cd, h = Math.min(g.h * Cd, canvas.height - y), dx = g.dx * Cd;
        if (h <= 0) continue;
        const s = gScratch.getContext('2d');
        s.clearRect(0, 0, Wd, h);
        s.drawImage(canvas, 0, y, Wd, h, 0, 0, Wd, h);
        ctx.drawImage(gScratch, 0, 0, Wd, h, dx, y, Wd, h);
        ctx.drawImage(gScratch, 0, 0, Wd, h, dx - Math.sign(dx) * Wd, y, Wd, h);   // wraps round, like the bed
      } else if (g.k === 'skip') {
        ctx.drawImage(backLayer, g.x0 * Cd, g.y * Cd, g.w * Cd, Cd, g.x0 * Cd, g.y * Cd, g.w * Cd, Cd);
      } else if (g.k === 'flip') {
        ctx.globalCompositeOperation = 'difference';               // navy <-> cream: the other yarn,
        ctx.fillStyle = cellMask;                                   // stitch by stitch, gaps kept
        ctx.fillRect(g.x * Cd, g.y * Cd, g.w * Cd, g.h * Cd);
        ctx.globalCompositeOperation = 'source-over';
      } else if (g.k === 'ladder') {
        const run = Math.min(g.max, ((now - g.t0) / 1000) * g.speed);
        const a = p > 0.85 ? (1 - p) / 0.15 : 1;                    // picked up again
        ctx.globalAlpha = a;
        ctx.fillStyle = YARN_GAP;
        ctx.fillRect(g.x * Cd, g.y * Cd, Cd, run * Cd);
        ctx.fillRect(g.x * Cd - Cd * 0.25, g.y * Cd, Cd * 1.5, run * Cd);   // the column opens up
        ctx.fillStyle = `rgba(${CREAM},0.78)`;                    // the floats left across the gap
        const rh = Math.max(1, Math.round(Cd * 0.16));
        for (let r = 0; r < run; r++) ctx.fillRect(g.x * Cd - Cd * 0.35, (g.y + r) * Cd + Cd * 0.42, Cd * 1.7, rh);
        ctx.fillStyle = `rgba(${CREAM},0.9)`;                     // the loose loop at the bottom of the run
        ctx.beginPath();
        ctx.arc(g.x * Cd + Cd * 0.5, (g.y + run) * Cd, Cd * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (g.k === 'thread') {
        const a = Math.min(1, p / 0.1, (1 - p) / 0.15);
        ctx.strokeStyle = `rgba(${CREAM},${0.85 * a})`;
        ctx.lineWidth = Math.max(1.5, Cd * 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i <= 18; i++) {
          const f = i / 18;
          const x = g.x + Math.sin(f * 4 + g.seed + now * 0.0011) * Cd * 2.2 * f + f * f * Cd * 4;
          const y = g.y + g.len * f;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
    }
  }

  // ---------------------------------------------------------------- frame
  function frame(t) {
    if (!backLayer) { requestAnimationFrame(frame); return; }               // not set up yet
    if (t < hangUntil) { last = t; requestAnimationFrame(frame); return; }   // the machine hangs
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016);
    last = t;
    now = t;
    reveal = Math.min(1, reveal + dt / 2.6);
    const rv = reveal < 0.5 ? 2 * reveal * reveal : 1 - Math.pow(-2 * reveal + 2, 2) / 2;

    hover();
    ambient(dt);
    updateFaces(dt);

    // activity, one pixel per stitch
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.globalCompositeOperation = 'source-over';
    dctx.clearRect(0, 0, dyn.width, dyn.height);
    dctx.setTransform(1 / C, 0, 0, 1 / C, 0, 0);
    dctx.globalCompositeOperation = 'lighter';
    drawStatic();
    drawBgFlicker(dt);
    drawSomaGlow(dt);
    drawFaceGlow();
    drawActive(dt);
    updateImpulses(dt);
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.drawImage(trail, 0, 0);
    dctx.setTransform(1 / C, 0, 0, 1 / C, 0, 0);
    drawSynapses(dt);
    drawSparks(dt);

    // scale up without smoothing and press it into stitch cells
    uctx.setTransform(1, 0, 0, 1, 0, 0);
    uctx.globalCompositeOperation = 'source-over';
    uctx.clearRect(0, 0, up.width, up.height);
    uctx.imageSmoothingEnabled = false;
    uctx.drawImage(dyn, 0, 0, gw * Cd, gh * Cd);
    uctx.globalCompositeOperation = 'destination-in';
    uctx.fillStyle = cellMask;
    uctx.fillRect(0, 0, up.width, up.height);

    // compose: far knit, near knit (cast on from the bottom), light
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(backLayer, 0, 0);
    ctx.globalAlpha = 0.9 * rv;
    ctx.drawImage(bgLayer, 0, 0);
    ctx.globalAlpha = 1;
    drawFaces();                       // behind the network: the branches run across them
    const rows = Math.ceil(rv * gh);
    if (rows > 0) {
      const sy = (gh - rows) * Cd;
      ctx.drawImage(fgLayer, 0, sy, fgLayer.width, fgLayer.height - sy, 0, sy, fgLayer.width, fgLayer.height - sy);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(up, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    drawGlitches();
    drawCursor(dt);
    hud(dt);

    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- setup
  function setup() {
    // a window with no size yet (hidden, minimised, a screen still waking): try again shortly
    if (!window.innerWidth || !window.innerHeight) { setTimeout(setup, 250); return; }
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    S = clamp(Math.min(W, H) / 900, 0.55, 1.6);
    Cd = Math.max(3, Math.round(STITCH * clamp(S, 0.8, 1.3) * DPR));   // whole device pixels per stitch
    C = Cd / DPR;
    gw = Math.ceil(W / C);
    gh = Math.ceil(H / C);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);

    dyn = makeCanvas(gw, gh);
    dctx = dyn.getContext('2d');
    trail = makeCanvas(gw, gh);
    tctx = trail.getContext('2d');
    up = makeCanvas(canvas.width, canvas.height);
    uctx = up.getContext('2d');

    impulses = []; sparks = []; active.clear();
    generate();
    buildGrid();
    renderStatic();
    buildFaceAssets();
  }

  function setPointer(e) {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.inside = true;
    mouse.lastMove = now;
  }

  canvas.addEventListener('pointermove', setPointer);
  canvas.addEventListener('pointerleave', () => { mouse.inside = false; });
  canvas.addEventListener('pointerdown', (e) => {
    setPointer(e);
    const hit = nearest(mouse.x, mouse.y, 60 * S);
    if (hit) stimulate(hit.b, hit.i, 1);
    burst(mouse.x, mouse.y, 14);
    mouse.ring = 1;
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(setup, 200);
  });

  window.Neural = {
    glitch(kind) { spawnGlitch(kind); },      // for tuning: Neural.glitch('ladder')
    setVoice(level) {
      voice = clamp(level || 0, 0, 1);
    },
    think(on) {
      thinking = !!on;
    },
    // grid: { cols, rows, cells } with cells 0 = outside the face, 1 = black, 2..4 = bone tones.
    // Adds a person; the faces before it fade. Returns the how-manyth face this is.
    addFace(grid) {
      return addPerson(grid);
    },
    setFace(grid) { return addPerson(grid); },
    // Neural's voice level (0..1) while it speaks: the faces' mouths move with it
    setMouth(level, who) {
      mouth = clamp(level || 0, 0, 1);
      mouthWho = who || 0;
    },
    // right after the picture is taken: the new face surfaces at once, so the visitor sees where it went
    introduceFace() {
      if (people.length) spawnFace({ p: people[0], life: 9000 });
    },
    showFaces(on) {
      if (on && !facesOn) nextFaceAt = Math.min(nextFaceAt, now + 700);
      facesOn = !!on;
    },
    get people() { return people.length; },
    // for the faces' own voices: up to n different people, newer ones more likely
    pickSpeakers(n) {
      const pool = people.slice(), out = [];
      while (out.length < n && pool.length) {
        let r = Math.random() * pool.reduce((s, p) => s + p.weight, 0), i = 0;
        while (i < pool.length - 1 && (r -= pool[i].weight) > 0) i++;
        const p = pool.splice(i, 1)[0];
        out.push({ id: p.id, weight: p.weight });
      }
      return out;
    },
    // make sure this person's face is out in the network (and stays a while): it is about to speak
    surface(id, ms = 9000) {
      const p = people.find((q) => q.id === id);
      if (!p) return;
      const f = faces.find((q) => q.p === p);
      if (f) f.life = Math.max(f.life, now - f.born + ms);
      else spawnFace({ p, life: ms + 2 * FACE_FADE });
    },
    get hasFace() { return people.length > 0; },
    fireAt(xNorm, strength = 0.8) {
      const x = clamp(xNorm, 0, 1) * W;
      const order = neurons.slice().sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
      let n = Math.random() < 0.7 ? order[0] : order[1];
      if (now < n.refract) n = order.find((o) => now >= o.refract) || n;
      const [b, i] = randomTip(n);
      spawn(pathToSoma(b, i), { speed: M(420, 560) * S, size: 0.8 });
      fire(n, strength);
    },
    excite(level) {
      const l = clamp(level, 0, 1);
      const count = Math.max(1, Math.round(l * 3));
      for (let k = 0; k < count; k++) fire(pick(neurons), 0.5 + 0.5 * l);
    },
    stimulateAt(x, y, strength = 1) {
      const hit = nearest(x, y, 80 * S);
      if (hit) stimulate(hit.b, hit.i, strength);
    },
  };

  setup();
  requestAnimationFrame(frame);
})();
