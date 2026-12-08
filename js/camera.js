/*
  Neural — the face

  On launch the page asks for the camera and shows the visitor a live,
  knitted mirror of their face (32 x 40 stitches, in the scarf's black and
  bone), with a scan line, target brackets and a live readout. Taking the
  picture is a small ceremony:

    countdown  3 · 2 · 1, with ticks, so they can hold still
    shutter    a full-screen flash and a mechanical click; the frame freezes
    encoding   the face re-knits row by row in blue and settles into bone,
               while the readout types what's happening
    release    the panel fades and the face surfaces in the network at once

  The camera is switched off the moment the picture is taken. Part of Neural
  is human, but this face is given, not taken: it never leaves this page. It
  isn't uploaded, saved, or sent to the server or to Claude, and it's gone
  when the page closes or the next visitor takes theirs ("new face" or F).

  The prompt always opens on launch ("not now" or Esc closes it).
*/
(() => {
  'use strict';

  const COLS = 32, ROWS = 40;          // stitches across / down
  const CELL = 8;                      // preview stitch size, css px
  // cell values 1..4, same palette as the network
  const TONES = ['#121731', '#8a8476', '#c9c0ae', '#eee7d5'];   // navy + the three creams (as in neural.js)
  const YELLOW = '#3a7cff';   // the signal colour (electric blue)

  const panel = document.getElementById('cam');
  const frame = panel.querySelector('.cam__frame');
  const preview = document.getElementById('cam-preview');
  const video = document.getElementById('cam-video');
  const note = document.getElementById('cam-note');
  const readout = document.getElementById('cam-readout');
  const count = document.getElementById('cam-count');
  const take = document.getElementById('cam-take');
  const skip = document.getElementById('cam-skip');
  const again = document.getElementById('facebtn');
  const flash = document.getElementById('flash');
  const NOTE = note.textContent;

  const pctx = preview.getContext('2d');
  const sample = document.createElement('canvas');
  sample.width = COLS * 4;
  sample.height = ROWS * 4;
  const sctx = sample.getContext('2d', { willReadFrequently: true });
  const tiny = document.createElement('canvas');
  tiny.width = COLS;
  tiny.height = ROWS;
  const tctx = tiny.getContext('2d', { willReadFrequently: true });

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // the face lives inside an oval; outside it, no stitches
  const inside = new Uint8Array(COLS * ROWS);
  let insideCount = 0;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const nx = (x + 0.5 - COLS / 2) / (COLS * 0.47);
      const ny = (y + 0.5 - ROWS / 2) / (ROWS * 0.49);
      if (nx * nx + ny * ny <= 1) { inside[y * COLS + x] = 1; insideCount++; }
    }
  }
  // ordered dither, so four tones still read as a face
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v / 16 - 0.47) * 0.12);

  let stream = null, raf = 0, open = false, busy = false, frozen = null;
  let lastStats = { lum: 0, contrast: 0 }, frameNo = 0, lastReadout = 0;

  // ---------------------------------------------------------------- the knitted mirror
  // the current video frame -> a 32 x 40 grid of stitch tones
  function grab() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    const aspect = COLS / ROWS;
    let sw = vh * aspect, sh = vh;
    if (sw > vw) { sw = vw; sh = vw / aspect; }
    sw *= 0.78; sh *= 0.78;                                  // a little tighter, around the face
    const sx = (vw - sw) / 2, sy = (vh - sh) / 2 - sh * 0.04;

    sctx.setTransform(-1, 0, 0, 1, sample.width, 0);         // mirror, like looking in a glass
    sctx.drawImage(video, sx, sy, sw, sh, 0, 0, sample.width, sample.height);
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(sample, 0, 0, COLS, ROWS);
    const d = tctx.getImageData(0, 0, COLS, ROWS).data;

    const base = new Float32Array(COLS * ROWS);
    for (let i = 0; i < COLS * ROWS; i++) base[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];

    // local contrast (unsharp mask): pull eyes, brows, nose and mouth apart from
    // the skin around them, so four tones still read as features, not a blob
    const lum = new Float32Array(COLS * ROWS), vals = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        let sum = 0, n = 0;
        for (let yy = Math.max(0, y - 2); yy <= Math.min(ROWS - 1, y + 2); yy++) {
          for (let xx = Math.max(0, x - 2); xx <= Math.min(COLS - 1, x + 2); xx++) { sum += base[yy * COLS + xx]; n++; }
        }
        const i = y * COLS + x;
        lum[i] = base[i] + 0.9 * (base[i] - sum / n);
        if (inside[i]) vals.push(lum[i]);
      }
    }
    vals.sort((a, b) => a - b);
    const lo = vals[Math.floor(vals.length * 0.05)] || 0;
    const hi = vals[Math.floor(vals.length * 0.95)] || 255;
    let mean = 0;
    for (const v of vals) mean += v;
    lastStats = { lum: clamp(mean / (vals.length || 1) / 255, 0, 1), contrast: clamp((hi - lo) / 255, 0, 1) };

    const cells = new Uint8Array(COLS * ROWS);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x;
        if (!inside[i]) continue;
        const v = Math.pow(clamp((lum[i] - lo) / Math.max(1, hi - lo), 0, 1), 0.9) + BAYER[(y % 4) * 4 + (x % 4)];
        cells[i] = v < 0.22 ? 1 : v < 0.45 ? 2 : v < 0.7 ? 3 : 4;
      }
    }
    return { cols: COLS, rows: ROWS, cells };
  }

  // draw the grid as stitches. `scanAt` (0..ROWS, optional): a blue band
  // passing down over the face; the face itself always stays visible.
  function render(grid, scanAt = -10) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = COLS * CELL, h = ROWS * CELL;
    if (preview.width !== Math.round(w * dpr)) {
      preview.width = Math.round(w * dpr);
      preview.height = Math.round(h * dpr);
    }
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pctx.clearRect(0, 0, w, h);
    const gap = 1.5, r = 1.8;
    for (let y = 0; y < ROWS; y++) {
      const burning = y >= scanAt - 1.5 && y < scanAt;
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x;
        const v = grid ? grid.cells[i] : 0;
        if (burning && v) pctx.fillStyle = YELLOW;
        else if (v) pctx.fillStyle = TONES[v - 1];
        else pctx.fillStyle = inside[i] ? 'rgba(238,231,213,0.07)' : 'rgba(238,231,213,0.025)';
        pctx.beginPath();
        if (pctx.roundRect) pctx.roundRect(x * CELL + gap / 2, y * CELL + gap / 2, CELL - gap, CELL - gap, r);
        else pctx.rect(x * CELL + gap / 2, y * CELL + gap / 2, CELL - gap, CELL - gap);
        pctx.fill();
        if (v >= 2 && !burning) {                             // the V of the knit loop
          const x0 = x * CELL + gap / 2, y0 = y * CELL + gap / 2, s = CELL - gap;
          pctx.strokeStyle = 'rgba(0,0,0,0.18)';
          pctx.lineWidth = 0.9;
          pctx.beginPath();
          pctx.moveTo(x0 + s * 0.16, y0 + s * 0.2);
          pctx.lineTo(x0 + s / 2, y0 + s * 0.84);
          pctx.lineTo(x0 + s * 0.84, y0 + s * 0.2);
          pctx.stroke();
        }
      }
    }
  }

  function setReadout(lines) {
    readout.textContent = lines.join('\n');
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (frozen) return;
    render(grab());
    frameNo++;
    if (t - lastReadout > 140) {
      lastReadout = t;
      setReadout([
        `SUBJECT · SCANNING ${String(frameNo).padStart(5, '0')}`,
        `LUMA ${lastStats.lum.toFixed(2)} · CONTRAST ${lastStats.contrast.toFixed(2)}`,
        `${insideCount.toLocaleString('en-US')} STITCHES · 4 TONES`,
      ]);
    }
  }

  // ---------------------------------------------------------------- sound
  // A scanner, not a camera: a buzzing head sweeps back and forth over the face
  // while it holds still, locks on with a pair of tones, then a flatbed pass
  // steps down the frozen face row by row.
  let actx = null;
  function sfx(kind, dur = 1) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { return; }
    const t = actx.currentTime;
    const out = actx.createGain();
    out.connect(actx.destination);
    const noise = (len) => {
      const n = Math.floor(actx.sampleRate * len);
      const buf = actx.createBuffer(1, n, actx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = actx.createBufferSource();
      src.buffer = buf;
      return src;
    };
    const tri = (lo, hi, cycles, n = 256) => {        // a sweep back and forth, as a value curve
      const c = new Float32Array(n);
      for (let i = 0; i < n; i++) { const ph = (i / (n - 1)) * cycles % 1; c[i] = lo + (hi - lo) * (1 - Math.abs(ph * 2 - 1)); }
      return c;
    };

    if (kind === 'scan') {
      // the head passing over them: a low electrical buzz through a band that sweeps
      // up and down the face, rising a little as it closes in
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.09, t + 0.18);
      out.gain.setValueAtTime(0.09, t + dur - 0.12);
      out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const bp = actx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 7;
      bp.frequency.setValueCurveAtTime(tri(380, 2600, dur * 1.5), t, dur);
      bp.connect(out);
      for (const [type, f0, f1, g] of [['sawtooth', 92, 128, 0.7], ['square', 184.6, 257, 0.25]]) {
        const o = actx.createOscillator(), og = actx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.linearRampToValueAtTime(f1, t + dur);
        og.gain.value = g;
        o.connect(og).connect(bp);
        o.start(t); o.stop(t + dur + 0.05);
      }
      const hiss = noise(dur), hp = actx.createBiquadFilter(), hg = actx.createGain();
      hp.type = 'highpass'; hp.frequency.value = 5000; hg.gain.value = 0.12;
      hiss.connect(hp).connect(hg).connect(bp);
      hiss.start(t);
      // data chatter: tiny high blips as it reads
      for (let s = 0.2; s < dur - 0.1; s += 0.045 + Math.random() * 0.07) {
        if (Math.random() < 0.45) continue;
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'square';
        o.frequency.value = 2200 + Math.random() * 2600;
        g.gain.setValueAtTime(0.018, t + s);
        g.gain.exponentialRampToValueAtTime(0.0001, t + s + 0.018);
        o.connect(g).connect(actx.destination);
        o.start(t + s); o.stop(t + s + 0.02);
      }
    } else if (kind === 'lock') {
      // acquired: a short static burst, then two clean rising tones
      const n = noise(0.05), hp = actx.createBiquadFilter(), ng = actx.createGain();
      hp.type = 'highpass'; hp.frequency.value = 3000;
      ng.gain.setValueAtTime(0.16, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      n.connect(hp).connect(ng).connect(actx.destination);
      n.start(t);
      [[1320, 0.02], [1980, 0.11]].forEach(([f, at]) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.09, t + at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.12);
        o.connect(g).connect(actx.destination);
        o.start(t + at); o.stop(t + at + 0.13);
      });
    } else if (kind === 'encode') {
      // a flatbed pass: the band slides from bright to dark as the line moves down
      // the face, chopped into steps at the row rate, over a stepper motor's whine
      const rows = 40;
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.11, t + 0.06);
      out.gain.setValueAtTime(0.11, t + dur - 0.1);
      out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const chop = actx.createGain();
      chop.gain.setValueCurveAtTime(Float32Array.from({ length: rows * 4 }, (_, i) => (i % 4 === 0 ? 0.25 : 1)), t, dur);
      chop.connect(out);
      const n = noise(dur), bp = actx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 4;
      bp.frequency.setValueAtTime(3400, t);
      bp.frequency.exponentialRampToValueAtTime(520, t + dur);
      n.connect(bp).connect(chop);
      n.start(t);
      const m = actx.createOscillator(), mg = actx.createGain(), lp = actx.createBiquadFilter();
      m.type = 'sawtooth';
      m.frequency.setValueAtTime(rows / dur * 2, t);
      lp.frequency.value = 900;
      mg.gain.value = 0.35;
      m.connect(lp).connect(mg).connect(chop);
      m.start(t); m.stop(t + dur + 0.05);
    }
  }

  // ---------------------------------------------------------------- open / close
  async function openCam() {
    if (open) return;
    open = true;
    busy = false;
    delete document.body.dataset.capturing;
    frozen = null;
    frameNo = 0;
    document.body.dataset.cam = 'open';
    panel.hidden = false;
    panel.classList.remove('is-done', 'is-encoding');
    requestAnimationFrame(() => panel.classList.add('is-open'));
    note.textContent = NOTE;
    take.disabled = true;
    skip.disabled = false;
    skip.textContent = 'not now';
    count.textContent = '';
    setReadout(['SUBJECT · WAITING FOR CAMERA', '', '']);
    render(null);
    try {
      const size = { width: { ideal: 640 }, height: { ideal: 480 } };
      stream = window.NeuralDevices
        ? await window.NeuralDevices.open('video', size)
        : await navigator.mediaDevices.getUserMedia({ video: { ...size, facingMode: 'user' }, audio: false });
      if (!open) { stopCam(); return; }                       // closed while the prompt was up
      video.srcObject = stream;
      await video.play();
      panel.classList.add('is-live');
      take.disabled = false;
      take.focus();
      loop(performance.now());
    } catch (err) {
      console.warn('[neural] camera unavailable:', err);
      note.textContent = 'no camera. Neural will make do with strangers.';
      setReadout(['SUBJECT · NOT FOUND', '', '']);
      skip.textContent = 'continue';
      skip.focus();
    }
  }

  function stopCam() {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    panel.classList.remove('is-live');
  }

  function closeCam() {
    stopCam();
    open = false;
    busy = false;
    delete document.body.dataset.capturing;
    panel.classList.remove('is-open');
    delete document.body.dataset.cam;
    setTimeout(() => { if (!open) panel.hidden = true; }, 600);
  }

  // ---------------------------------------------------------------- the ceremony
  async function capture() {
    if (!stream || busy || frozen) return;
    busy = true;
    document.body.dataset.capturing = '1';          // converse.js stays quiet during the ceremony
    take.disabled = true;
    skip.disabled = true;

    // 3 · 2 · 1
    note.textContent = 'hold still.';
    sfx('scan', 3 * 0.65);                                     // the scanner reads them through the count
    for (const n of ['3', '2', '1']) {
      if (!open) return;
      count.textContent = n;
      count.classList.remove('is-pop');
      void count.offsetWidth;                                  // restart the animation
      count.classList.add('is-pop');
      await sleep(650);
    }
    count.textContent = '';
    if (!open || !stream) return;

    // shutter
    const grid = grab();
    sfx('lock');
    flash.classList.remove('is-firing');
    void flash.offsetWidth;
    flash.classList.add('is-firing');
    stopCam();                                                 // camera light off immediately
    if (!grid) { busy = false; delete document.body.dataset.capturing; closeCam(); return; }
    frozen = grid;
    render(grid);                                              // the face stays exactly as they saw it
    setReadout(['SUBJECT · ACQUIRED', 'FRAME FROZEN · CAMERA OFF', '']);
    await sleep(420);

    // encoding: one blue pass down over the frozen face, row by row
    panel.classList.add('is-encoding');
    note.textContent = 'knitting you in.';
    const t0 = performance.now(), dur = 1100;
    sfx('encode', dur / 1000);
    await new Promise((resolve) => {
      const step = (t) => {
        const p = clamp((t - t0) / dur, 0, 1);
        const rows = p * (ROWS + 2);
        render(grid, rows);
        setReadout([
          'SUBJECT · ENCODING',
          `ROW ${String(Math.min(ROWS, Math.floor(rows))).padStart(2, '0')} / ${ROWS}`,
          `${Math.round(p * insideCount).toLocaleString('en-US')} / ${insideCount.toLocaleString('en-US')} STITCHES`,
        ]);
        if (p < 1) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
    render(grid);
    panel.classList.remove('is-encoding');
    panel.classList.add('is-done');

    // hand it over
    const held = window.Neural.addFace(grid);
    setReadout([
      'SUBJECT · WOVEN INTO THE NETWORK',
      held > 1 ? `FACE ${String(held).padStart(2, '0')} · THE OLDER FACES FADE` : 'FACE 01 · THE FIRST',
      'STORED NOWHERE · GONE WHEN THE PAGE CLOSES',
    ]);
    note.textContent = "there you are. you're part of it now.";
    await sleep(1500);
    closeCam();
    setTimeout(() => {
      window.Neural.introduceFace();
      if (window.NeuralTalk) window.NeuralTalk.welcome(held);      // it speaks first: no button needed
    }, 450);
  }

  take.addEventListener('click', capture);
  skip.addEventListener('click', closeCam);
  again.addEventListener('click', openCam);
  window.addEventListener('keydown', (e) => {
    if (open && e.key === 'Escape' && !busy) closeCam();
    else if (!open && (e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey) openCam();
  });

  setTimeout(openCam, 900);                                         // always: the landing page asks for a face
})();
