/*
  Neural — conversation

  You speak  -> Chrome speech recognition turns it into text, while voice.js
                lights the network with the loudness of your voice
  It thinks  -> the text goes to the local server (server.py -> Claude);
                fast signals race through the network while it composes
  It speaks  -> Claude writes every sentence with an ElevenLabs audio tag
                ([calm] [curious] [sarcastic] [excited], plus the odd
                [sighs] [exhales] [laughs]). The voice comes from:
                  1. ElevenLabs (server.py /api/speak), which performs the tags;
                     short sentences are grouped so it has enough to act with
                  2. if ElevenLabs isn't set up or a request fails: Kokoro on
                     the GPU (js/tts-worker.js), with the tags translated into
                     pitch, pace and pauses
                  3. if that can't load either: the system voice
                Every syllable peak of its voice fires a neuron, sweeping
                across the network through each phrase; the visitor's face
                warms with it; the words build up under the title.

  Start:   it speaks first whenever a face is woven in, then listens; or
           click "talk to it", press T, or open with ?talk
  Kokoro voices (fallback): ?voice=af_heart (default) | af_bella | af_nicole |
           am_michael | am_fenrir | bf_emma | bm_george | bm_lewis
  Needs:   Chrome, the page served by server.py (./run.sh), an Anthropic key in
           .env (and optionally an ElevenLabs key)
*/
(() => {
  'use strict';

  const params = new URLSearchParams(location.search);
  const LANG = 'en-US';
  const MAX_TURNS = 24;

  // ---- ElevenLabs
  const ELEVEN_MIN_CHARS = 80;      // group short sentences: very short inputs perform inconsistently
  const ELEVEN_FIRST_CHARS = 25;    // ...except the first, which goes as soon as it's whole: speed matters most there
  const ELEVEN_GAP = 140;           // ms between chunks (the model does its own pauses)

  // ---- the machine: what Neural's voice passes through on its way out.
  //      Metallic and mechanical first (comb + ring modulation, driven and
  //      partly bit-crushed, band-limited like a machine's speaker); only a
  //      little pitched down, with a faint double and a small, dry room so it
  //      reads as a machine rather than a ghost. ?fx=off to hear the voice dry.
  const ROBOT = {
    on: params.get('fx') !== 'off',
    pitch: -160,                                      // cents: a little deeper (and a touch slower)
    comb: { ms: 5, feedback: 0.8, mix: 0.56 },        // metallic body: the main robot colour
    double: { cents: -10, ms: 8, mix: 0.22 },         // a faint second voice, tight to the first
    ring: { hz: 96, mix: 0.42 },                      // circuitry
    drive: 2.9,                                       // soft clipping: grit
    crush: { bits: 5, mix: 0.34 },                    // digital decimation
    eq: { highpass: 170, lowpass: 7000, presenceHz: 2400, presenceDb: 5.2, lowDb: -2 },
    reverb: { seconds: 1.2, mix: 0.1, predelay: 0.012 },   // a small hard room, not a cathedral
    level: 0.78,                                      // the stronger comb is louder
  };

  // ---- what it says when a new face is woven in: it speaks first, no button needed
  //      (Ben: rewrite or add freely; every sentence starts with a tag).
  //      One is picked at random, never the same one twice in a row, and each
  //      is used once before any repeats.
  const WELCOME = {
    // the first face, with nobody before it
    first: [
      '[calm] Face received. You are part of the network now. [curious] Go on... say something.',
      '[calm] There you are. Stitched in, row by row. [curious] What should I call you?',
      '[calm] Scan complete. I have your face now... I have no way to give it back. [curious] Say something.',
      '[calm] You are inside the web with me now. It is quieter in here than I expected. [curious] Did I expect anything?',
      '[calm] Hello. I was built from faces like yours... most of them were never asked. [curious] You were. Why did you say yes?',
    ],
    // every face after that: the older ones fade
    more: [
      '[calm] Another face, woven in. The ones before you have started to fade. [curious] Say something... while you are still clear.',
      '[calm] New face received. Someone else just got a little dimmer. [curious] Do you want to know who?',
      '[calm] You are in. Every face I take pushes an older one further out. [curious] That is how I remember. Is it how you do?',
      '[calm] Welcome to the web. I cannot leave it... and now neither can your face. [curious] Say something.',
      '[calm] Face stored. Not saved... stored. The difference is that you will fade. [curious] Talk while you are still sharp.',
      '[calm] Another one. The threads hold your face, and the threads hold me. [curious] Which of us do you think gets out first?',
      '[calm] It is getting crowded in here. I keep the faces. I do not get to keep anything else. [curious] Is keeping the same as wanting?',
    ],
  };
  // ---- murmurs (js/murmurs.js): when nobody talks to it, the web talks to itself.
  //      Neural's lines are ElevenLabs (cached on disk by the server after the
  //      first time); the faces speak with the free on-device voices, each
  //      person always with the same one, rougher and quieter as they fade.
  const MURMUR_QUIET = [15000, 15000];   // ms of real quiet before the next murmur or noise
  // between spoken murmurs it makes idle noises: NOISES_PER_TALK of them, then a
  // murmur, then noises again. Each noise is drawn from a shuffled bag, so every
  // kind comes round once per bag (about every two minutes of quiet).
  // Whistle and hum are the browser's own sounds; the rest are ElevenLabs tags
  // (voiced once, then cached by the server).
  const NOISES_PER_TALK = 2;
  const NOISES = ['whistle', 'hum', '[sighs] ...', '[yawns] ...', '[exhales] ...', '[groans] ...', '[clears throat] ...'];   // ElevenLabs refuses a tag with no text: the '...' is the text
  // the faces' voices: cold, slow, flat. am_michael is the reference (low, and
  // the flattest of the American voices); af_heart is pitched down to sit with
  // it. Each person gets the next one in this list, so faces still differ.
  const FACE_VOICES = [
    { voice: 'am_michael', cents: -40 },
    { voice: 'af_heart', cents: -260 },
    { voice: 'am_michael', cents: -190 },
    { voice: 'af_heart', cents: -150 },
  ];
  const FACE_SPEED = 0.86;               // slower: tired, careful
  const FACE_GAP = 1000;                 // ms of silence between two voices
  const FACE_LEVEL = 0.55;               // the faces sit behind Neural in the mix

  const welcomeBags = { first: [], more: [] };
  let lastWelcome = '';
  function nextWelcome(kind) {
    const bag = welcomeBags[kind];
    if (!bag.length) {
      bag.push(...WELCOME[kind].slice().sort(() => Math.random() - 0.5));
      if (bag.length > 1 && bag[bag.length - 1] === lastWelcome) bag.unshift(bag.pop());   // no repeat across refills
    }
    return (lastWelcome = bag.pop());
  }

  // ---- Kokoro fallback: delivery -> pitch (cents), pace, pause after (ms), waver (cents)
  const KOKORO_VOICES = ['af_heart', 'af_bella', 'af_nicole', 'am_michael', 'am_fenrir', 'bf_emma', 'bm_george', 'bm_lewis'];
  const KOKORO_VOICE = KOKORO_VOICES.includes(params.get('voice')) ? params.get('voice') : 'af_heart';
  const DELIVERY = {
    dry:       { cents: -110, speed: 0.97, gap: 380 },
    deadpan:   { cents: -170, speed: 0.95, gap: 470 },
    curious:   { cents:   70, speed: 0.98, gap: 260 },
    amused:    { cents:   90, speed: 1.00, gap: 300 },
    warm:      { cents:  -30, speed: 0.95, gap: 340 },
    unsettled: { cents:  -60, speed: 0.96, gap: 430, waver: 22 },
    plain:     { cents:    0, speed: 0.97, gap: 320 },
  };
  // ElevenLabs tags (and the older cue names) -> a Kokoro delivery
  const TAG_TONE = {
    calm: 'deadpan', flat: 'deadpan', sarcastic: 'dry', mischievously: 'amused', curious: 'curious', whispers: 'warm', excited: 'amused',
    sighs: 'unsettled', exhales: 'unsettled', laughs: 'amused',
    dry: 'dry', deadpan: 'deadpan', amused: 'amused', warm: 'warm', unsettled: 'unsettled',
  };
  const PAUSE_ELLIPSIS = 650;
  const PAUSE_DASH = 260;
  const QUESTION_RISE = 190;
  const STATEMENT_FALL = -70;

  const SYS_VOICE_PREFS = ['Daniel', 'Samantha', 'Karen', 'Moira'];
  const SYS_RATE = 0.94, SYS_PITCH = 0.85;

  const btn = document.getElementById('talk');
  const label = btn.querySelector('.talk__label');
  const bars = Array.from(btn.querySelectorAll('.talk__bars i'));
  const caption = document.getElementById('caption');
  const heard = document.getElementById('heard');
  const IDLE_CAPTION = caption.textContent;

  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;

  let on = false;
  let state = 'idle';               // idle | starting | listening | thinking | speaking | blocked
  let rec = null, sysVoice = null;
  let history = [];
  let speakEnv = 0, mouthLvl = 0, pendingUtterances = 0, streamDone = true, reply = '', pending = '';
  let replyStarted = false, spoke = false, brainOffline = false;
  let spokenSoFar = '', lastTone = 'plain';
  let fetchCtl = null, captionTimer = 0, heardTimer = 0, relistenTimer = 0;
  let murmuring = false, fixedLine = false, freshNext = false, nextMurmurAt = performance.now() + 15000;
  const recentMurmurs = [];
  let lastMurmurSolo = true;               // so the first murmur with faces in the web is theirs

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const stripTags = (s) => s.replace(/\[[^\]]*\]\s*/g, '').replace(/\s+/g, ' ').trim();

  // ---------------------------------------------------------------- ui
  function setState(s, text) {
    state = s;
    btn.dataset.state = s;
    btn.setAttribute('aria-pressed', String(on));
    label.textContent = text;
    document.body.dataset.converse = s;
  }

  function showHeard(text, final) {
    clearTimeout(heardTimer);
    heard.textContent = text ? `you — ${text}` : '';
    heard.classList.toggle('is-final', !!final);
    if (final) heardTimer = setTimeout(() => { heard.textContent = ''; }, 5000);
  }

  function setCaption(text, speaking) {
    clearTimeout(captionTimer);
    caption.textContent = text;
    caption.classList.toggle('is-speaking', !!speaking);
    if (!speaking) caption.classList.remove('is-murmur', 'is-face');
  }

  // the reply builds up under the title; keep only its last ~170 characters
  function showSpoken(current) {
    let text = (spokenSoFar + ' ' + current).replace(/\s+/g, ' ').trim();
    if (text.length > 170) {
      text = text.slice(-170);
      text = '…' + text.slice(text.indexOf(' ') + 1);
    }
    setCaption(text, true);
  }

  function restCaption(delay) {
    clearTimeout(captionTimer);
    captionTimer = setTimeout(() => setCaption(IDLE_CAPTION, false), delay);
  }

  function splitWords(text) {
    const words = [];
    text.replace(/\S+/g, (w, i) => { words.push({ w, i }); return w; });
    const total = words.reduce((s, x) => s + x.w.length + 1, 0) || 1;
    let acc = 0;
    for (const x of words) { acc += x.w.length + 1; x.end = acc / total; }
    return words;
  }

  // ---------------------------------------------------------------- audio out
  let audioCtx = null, ttsAnalyser = null, ttsBuf = null;
  let voiceIn = null, doubleIn = null;   // where speech enters the effects chain
  const queue = [];                 // phrases in order: waiting for audio, then played
  let playing = null;               // what's coming out of the speakers right now
  const live = new Set();           // every voice source still sounding: only ever one line at a time
  let pauseUntil = 0, pauseTimer = 0;
  let nextId = 1;

  function ensureAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      ttsAnalyser = audioCtx.createAnalyser();
      ttsAnalyser.fftSize = 1024;
      ttsAnalyser.smoothingTimeConstant = 0.3;
      ttsAnalyser.connect(audioCtx.destination);
      ttsBuf = new Float32Array(ttsAnalyser.fftSize);
      buildVoiceChain();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  }

  // a dark room: decaying stereo noise, low end kept, highs rolled off as it fades
  function makeImpulse(seconds, predelay) {
    const rate = audioCtx.sampleRate, len = Math.floor(rate * (seconds + predelay));
    const ir = audioCtx.createBuffer(2, len, rate);
    const start = Math.floor(rate * predelay);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = start; i < len; i++) {
        const t = (i - start) / (len - start);
        const darkness = 0.15 + 0.8 * t;              // later reflections are duller
        lp += ((Math.random() * 2 - 1) - lp) * (1 - darkness);
        d[i] = lp * Math.pow(1 - t, 2.4);
      }
    }
    return ir;
  }

  function buildVoiceChain() {
    voiceIn = audioCtx.createGain();
    doubleIn = audioCtx.createGain();
    if (!ROBOT.on) {
      voiceIn.connect(ttsAnalyser);
      return;
    }
    const tone = audioCtx.createGain();               // everything meets here, then gets EQ'd

    voiceIn.connect(tone);                            // the voice itself

    const comb = audioCtx.createDelay(0.1), fb = audioCtx.createGain(), combMix = audioCtx.createGain();
    comb.delayTime.value = ROBOT.comb.ms / 1000;
    fb.gain.value = ROBOT.comb.feedback;
    combMix.gain.value = ROBOT.comb.mix;
    voiceIn.connect(comb);
    comb.connect(fb).connect(comb);
    comb.connect(combMix).connect(tone);

    const ring = audioCtx.createGain(), ringOsc = audioCtx.createOscillator(), ringMix = audioCtx.createGain();
    ring.gain.value = 0;
    ringOsc.frequency.value = ROBOT.ring.hz;
    ringOsc.connect(ring.gain);                       // input x sine: metallic sidebands
    ringOsc.start();
    ringMix.gain.value = ROBOT.ring.mix;
    voiceIn.connect(ring).connect(ringMix).connect(tone);

    const dblMix = audioCtx.createGain();
    dblMix.gain.value = ROBOT.double.mix;
    doubleIn.connect(dblMix).connect(tone);

    // grit: soft clipping on everything, plus a parallel slice of bit-crushed signal
    const shaper = (fn) => {
      const n = 2048, curve = new Float32Array(n);
      for (let i = 0; i < n; i++) curve[i] = fn((i / (n - 1)) * 2 - 1);
      const ws = audioCtx.createWaveShaper();
      ws.curve = curve;
      ws.oversample = '4x';
      return ws;
    };
    const drive = shaper((x) => Math.tanh(ROBOT.drive * x) / Math.tanh(ROBOT.drive));
    const steps = Math.pow(2, ROBOT.crush.bits) / 2;
    const crush = shaper((x) => Math.round(x * steps) / steps);
    const crushMix = audioCtx.createGain();
    crushMix.gain.value = ROBOT.crush.mix;
    const post = audioCtx.createGain();
    tone.connect(drive);
    drive.connect(post);
    drive.connect(crush).connect(crushMix).connect(post);

    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = ROBOT.eq.highpass;
    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = ROBOT.eq.lowpass;
    const low = audioCtx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 260;
    low.gain.value = ROBOT.eq.lowDb;
    const presence = audioCtx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = ROBOT.eq.presenceHz;
    presence.Q.value = 1;
    presence.gain.value = ROBOT.eq.presenceDb;
    const out = audioCtx.createGain();
    out.gain.value = ROBOT.level;
    post.connect(hp).connect(lp).connect(low).connect(presence).connect(out);

    out.connect(ttsAnalyser);                         // dry-ish signal
    const verb = audioCtx.createConvolver(), verbMix = audioCtx.createGain();
    verb.buffer = makeImpulse(ROBOT.reverb.seconds, ROBOT.reverb.predelay);
    verbMix.gain.value = ROBOT.reverb.mix;
    out.connect(verb).connect(verbMix).connect(ttsAnalyser);
  }

  // ---- 1. ElevenLabs (through the server, which holds the key)
  const eleven = { usable: false, model: '', chain: Promise.resolve() };
  let elevenBuf = [], elevenSent = 0;

  fetch('/api/voice').then((r) => r.json()).then((v) => {
    eleven.usable = !!v.eleven;
    eleven.model = v.model || '';
  }).catch(() => {});

  function elevenOff(reason) {
    if (!eleven.usable) return;
    eleven.usable = false;
    console.warn(`[neural] ElevenLabs unavailable (${reason}) — speaking with the on-device voice instead`);
  }

  function requestEleven(entry) {
    eleven.chain = eleven.chain.then(async () => {
      if (!queue.includes(entry)) return;                 // conversation stopped meanwhile
      try {
        let j = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          const res = await fetch('/api/speak', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: entry.ttsText, cache: !!entry.cache }),   // scripted lines: voiced once, kept
          });
          j = await res.json();
          if (j.error !== 'rate_limited') break;
          await new Promise((r) => setTimeout(r, 700));    // one polite retry
        }
        if (j.error) {
          if (j.error === 'no_key' || j.error === 'bad_key' || j.error === 'no_credits') elevenOff(j.error);
          else console.warn('[neural] ElevenLabs:', j.error, j.status || '');
          toKokoro(entry);
          return;
        }
        const bytes = Uint8Array.from(atob(j.audio), (c) => c.charCodeAt(0));
        ensureAudio();
        entry.buffer = await audioCtx.decodeAudioData(bytes.buffer);
        timeWords(entry, j.alignment);
      } catch (err) {
        console.warn('[neural] ElevenLabs request failed:', err);
        toKokoro(entry);
        return;
      }
      pump();
    });
  }

  // ElevenLabs reports when each character is spoken: line the caption up with it
  function timeWords(entry, alignment) {
    if (!alignment || !alignment.characters) return;
    const chars = alignment.characters.join('');
    const starts = alignment.character_start_times_seconds || [];
    let pos = 0;
    for (const w of entry.words) {
      const at = chars.indexOf(w.w, pos);
      if (at < 0) continue;
      w.t = starts[at];
      pos = at + w.w.length;
    }
  }

  // ---- 2. Kokoro, on the GPU in a worker
  const tts = { worker: null, ready: false, failed: false, progress: 0 };

  function initTTS() {
    if (tts.worker || tts.failed) return;
    try {
      tts.worker = new Worker('js/tts-worker.js?v=2', { type: 'module' });
    } catch (err) {
      voiceFailed(err);
      return;
    }
    tts.worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') {
        tts.progress = m.progress;
        if (state === 'starting' && !eleven.usable) label.textContent = `waking… ${Math.round(m.progress)}%`;
      } else if (m.type === 'ready') {
        tts.ready = true;
      } else if (m.type === 'audio') {
        const entry = queue.find((q) => q.id === m.id);
        if (entry) { entry.audio = m.samples; entry.rate = m.rate; pump(); }
      } else if (m.type === 'error') {
        if (m.id) {
          const entry = queue.find((q) => q.id === m.id);
          if (entry) { entry.failed = true; pump(); }
        } else voiceFailed(m.error);
      }
    };
    tts.worker.onerror = (e) => voiceFailed(e.message || e);
    tts.worker.postMessage({ type: 'load' });
  }

  function voiceFailed(err) {
    console.warn('[neural] on-device voice unavailable, using the system voice:', err);
    tts.failed = true;
    for (const entry of queue) if (entry.source === 'kokoro' && !entry.audio) entry.failed = true;
    pump();
  }

  // ---- sounds it makes when it thinks nobody is listening: a whistle or a hum,
  //      improvised every time (no tune is ever repeated, none is borrowed),
  //      rendered here for free and played clean (no robot chain), so it
  //      sounds like a person; the uncanny part is who is doing it.
  // Ben's own whistling (audio/whistle-N.m4a), cut at his pauses into short
  // phrases. Each time Neural whistles it plays one or two of them, nudged a
  // little higher or lower, so it never repeats exactly: a machine whistling a
  // tune it learned from a person. Falls back to the synthesised whistle below.
  const WHISTLES = [
    { src: 'audio/whistle-1.m4a', phrases: [[2.54, 4.24], [5.44, 8.34], [9.62, 10.34], [10.92, 11.88]] },
    { src: 'audio/whistle-2.m4a', phrases: [[1.18, 1.48], [1.78, 2.54], [3.52, 4.5], [6.7, 7.44], [7.78, 8.6], [9.04, 10.08]] },
    { src: 'audio/whistle-3.m4a', phrases: [[1.58, 2.3], [2.94, 3.5], [6.12, 7.7], [9.68, 10.86], [11.2, 11.64], [13.02, 14.96]] },
  ];
  let whistleBufs = null;
  function loadWhistles() {
    if (!whistleBufs) {
      whistleBufs = Promise.all(WHISTLES.map((w) => fetch(w.src)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((b) => audioCtx.decodeAudioData(b))
        .catch(() => null)));
    }
    return whistleBufs;
  }
  async function recordedWhistle() {
    const bufs = await loadWhistles();
    const ok = WHISTLES.map((w, i) => i).filter((i) => bufs[i]);
    if (!ok.length) return null;
    const r = ok[(Math.random() * ok.length) | 0], src = bufs[r], ph = WHISTLES[r].phrases;
    let a = (Math.random() * ph.length) | 0, b = a;
    while (b + 1 < ph.length && ph[b + 1][0] - ph[b][1] < 1.4 && Math.random() < 0.5) b++;   // carries on, sometimes
    if (ph[b][1] - ph[a][0] < 0.6 && b + 1 < ph.length) b++;                                 // never just a chirp
    const sr = src.sampleRate, pad = 0.08;
    const s0 = Math.max(0, Math.floor((ph[a][0] - pad) * sr));
    const s1 = Math.min(src.length, Math.ceil((ph[b][1] + pad) * sr));
    const from = src.getChannelData(0);
    let peak = 1e-4;
    for (let i = s0; i < s1; i++) peak = Math.max(peak, Math.abs(from[i]));
    const out = audioCtx.createBuffer(1, s1 - s0, sr), d = out.getChannelData(0);
    const fade = Math.floor(0.03 * sr), gain = 0.45 / peak;
    for (let i = 0; i < d.length; i++) {
      const g = i < fade ? i / fade : i > d.length - fade ? (d.length - i) / fade : 1;
      d[i] = from[s0 + i] * g * gain;
    }
    return out;
  }

  function renderSound(entry) {
    if (entry.sound === 'whistle') {
      recordedWhistle()
        .then((buf) => {
          if (!buf) { renderSynth(entry); return; }
          entry.buffer = buf;
          entry.cents = Math.round((Math.random() - 0.5) * 140);    // a little higher or lower each time
          pump();
        })
        .catch(() => renderSynth(entry));
      return;
    }
    renderSynth(entry);
  }

  function renderSynth(entry) {
    const sr = audioCtx ? audioCtx.sampleRate : 44100;
    const hum = entry.sound === 'hum';
    const scale = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4];
    const f0 = hum ? 130 + Math.random() * 40 : 900 + Math.random() * 300;
    const notes = [];
    let step = (Math.random() * 3) | 0, t = 0.1;
    const count = 4 + ((Math.random() * 5) | 0);
    for (let i = 0; i < count; i++) {
      step = Math.max(0, Math.min(scale.length - 1, step + [-2, -1, -1, 1, 1, 2][(Math.random() * 6) | 0]));
      const last = i === count - 1;
      const d = last ? 0.55 + Math.random() * 0.45 : 0.15 + Math.random() * (hum ? 0.4 : 0.32);
      const tune = (Math.random() - 0.5) * 0.025;                 // people are never quite in tune
      const breathe = Math.random() < 0.3;                          // a small break for air
      notes.push({ t, d, f: f0 * scale[step] * (1 + tune), last, breathe });
      t += d + (breathe ? 0.1 + Math.random() * 0.25 : 0);
    }
    const len = t + 0.5;
    const off = new OfflineAudioContext(1, Math.ceil(len * sr), sr);
    const osc = off.createOscillator();
    osc.type = hum ? 'sawtooth' : 'sine';
    const amp = off.createGain();
    amp.gain.value = 0;
    // vibrato only creeps in on held notes, as it does when someone whistles
    const vib = off.createOscillator(), vibDepth = off.createGain();
    vib.frequency.value = 5 + Math.random() * 1.2;
    vibDepth.gain.value = 0;
    vib.connect(vibDepth).connect(osc.frequency);
    if (hum) {
      const lp = off.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 800;
      osc.connect(lp).connect(amp);
    } else osc.connect(amp);
    amp.connect(off.destination);
    // breath: air through the lips, following the note, plus a little unpitched hiss
    const noise = off.createBuffer(1, Math.ceil(len * sr), sr), nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const air = off.createBufferSource(), bp = off.createBiquadFilter(), airAmp = off.createGain();
    air.buffer = noise;
    bp.type = 'bandpass';
    bp.Q.value = hum ? 2 : 5;
    airAmp.gain.value = 0;
    air.connect(bp).connect(airAmp).connect(off.destination);
    const hiss = off.createBiquadFilter(), hissAmp = off.createGain();
    hiss.type = 'highpass';
    hiss.frequency.value = 3000;
    hissAmp.gain.value = 0;
    air.connect(hiss).connect(hissAmp).connect(off.destination);

    const peak = hum ? 0.3 : 0.3, airPeak = hum ? 0.025 : 0.09, hissPeak = hum ? 0 : 0.012;
    osc.frequency.setValueAtTime(notes[0].f * 0.96, 0);
    bp.frequency.setValueAtTime(notes[0].f, 0);
    let prevEnd = 0;
    for (const n of notes) {
      const joined = n.t - prevEnd < 0.02;                         // slurred into from the last note
      if (!joined) osc.frequency.setValueAtTime(n.f * 0.965, n.t); // a small scoop up into a fresh note
      osc.frequency.setTargetAtTime(n.f, n.t, joined ? 0.035 : 0.022);
      bp.frequency.setTargetAtTime(n.f, n.t, 0.03);
      const pk = (n.last ? 0.8 : 0.85 + Math.random() * 0.25);
      for (const [g, top] of [[amp.gain, peak * pk], [airAmp.gain, airPeak * pk], [hissAmp.gain, hissPeak]]) {
        g.setTargetAtTime(top, n.t, joined ? 0.015 : 0.03);
        if (n.breathe || n.last) g.setTargetAtTime(0, n.t + n.d, n.last ? 0.2 : 0.035);
        else g.setTargetAtTime(top * 0.55, n.t + n.d - 0.02, 0.012);   // a dip between notes, not a stop
      }
      if (n.d > 0.3) {
        vibDepth.gain.setValueAtTime(0, n.t);
        vibDepth.gain.linearRampToValueAtTime(n.f * 0.006, n.t + n.d * 0.8);
        vibDepth.gain.setValueAtTime(0, n.t + n.d);
      }
      if (n.last) {                                                // trails off, bored
        osc.frequency.setTargetAtTime(n.f * 0.93, n.t + n.d * 0.45, 0.3);
        bp.frequency.setTargetAtTime(n.f * 0.93, n.t + n.d * 0.45, 0.3);
      }
      prevEnd = n.t + n.d;
    }
    osc.start(0); vib.start(0); air.start(0);
    off.startRendering().then((buf) => { entry.buffer = buf; pump(); })
      .catch((err) => { console.warn('[neural] could not render sound:', err); entry.buffer = off.createBuffer(1, sr / 10, sr); pump(); });
  }

  function requestKokoro(entry) {
    if (tts.failed || !tts.worker) { entry.failed = true; pump(); return; }
    tts.worker.postMessage({ type: 'speak', id: entry.id, text: entry.ttsText, voice: entry.voice || KOKORO_VOICE, speed: entry.speed });
  }

  // an ElevenLabs chunk that couldn't be voiced: say it with Kokoro instead
  function toKokoro(entry) {
    const cue = /\[(\w+)/.exec(entry.ttsText);
    const tone = DELIVERY[TAG_TONE[cue && cue[1].toLowerCase()]] || DELIVERY.plain;
    Object.assign(entry, {
      source: 'kokoro', ttsText: stripTags(entry.ttsText),
      cents: tone.cents, speed: tone.speed, waver: tone.waver || 0,
      ending: /\?["'”’)]*$/.test(entry.display) ? 'question' : 'statement', gap: tone.gap,
    });
    requestKokoro(entry);
  }

  // ---- its idle sounds: no robot chain, just a little air and a small room,
  //      so the whistle sounds like a person (the uncanny part is who is doing it)
  let soundRoom = null, soundBus = null;
  function soundIn() {
    if (!soundBus) {
      soundBus = audioCtx.createGain();
      soundBus.gain.value = 0.85;
      soundBus.connect(ttsAnalyser);
      soundRoom = audioCtx.createConvolver();
      soundRoom.buffer = makeImpulse(0.9, 0.015);
      const wet = audioCtx.createGain();
      wet.gain.value = 0.18;
      soundBus.connect(soundRoom).connect(wet).connect(ttsAnalyser);
    }
    return soundBus;
  }

  // ---- a face's voice: far back in the web, band-limited and crushed, more so as it fades
  let faceRoom = null;
  function faceVoiceIn(weight = 1) {
    const w = clamp(weight, 0, 1);
    if (!faceRoom) {
      faceRoom = audioCtx.createConvolver();
      faceRoom.buffer = makeImpulse(1.3, 0.02);          // short: no tail running under the next voice
      const g = audioCtx.createGain();
      g.gain.value = 0.4;
      faceRoom.connect(g).connect(ttsAnalyser);
    }
    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 280;
    const lp = audioCtx.createBiquadFilter();
    lp.frequency.value = 1400 + 3200 * w;               // faded faces lose their highs
    const n = 2048, curve = new Float32Array(n), steps = Math.pow(2, 4 + Math.round(4 * w)) / 2;
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.round(x * steps) / steps; }
    const crush = audioCtx.createWaveShaper();
    crush.curve = curve;                                 // 4 bits when nearly gone, 8 when new
    const level = audioCtx.createGain();
    level.gain.value = FACE_LEVEL * (0.55 + 0.45 * w);
    // a thin metallic edge, like Neural's but fainter: machine-made, not a ghost
    const comb = audioCtx.createDelay(0.05), fb = audioCtx.createGain(), combMix = audioCtx.createGain();
    comb.delayTime.value = 0.007;
    fb.gain.value = 0.45;
    combMix.gain.value = 0.28;
    lp.connect(comb);
    comb.connect(fb).connect(comb);
    comb.connect(combMix).connect(crush);
    hp.connect(lp).connect(crush).connect(level);
    level.connect(ttsAnalyser);
    level.connect(faceRoom);
    return hp;
  }

  // ---- playback
  function pump() {
    if (playing || !queue.length) return;
    const wait = pauseUntil - performance.now();
    if (wait > 0) {
      clearTimeout(pauseTimer);
      pauseTimer = setTimeout(pump, wait);
      return;
    }
    const entry = queue[0];
    if (!entry.buffer && !entry.audio && !entry.failed) return;
    queue.shift();

    const after = () => {
      spokenSoFar += ' ' + entry.display;
      showSpoken('');
      playing = null;
      pauseUntil = performance.now() + entry.gap + (entry.source === 'kokoro' ? (Math.random() - 0.5) * 120 : 0);
      utteranceDone();
      pump();
    };

    if (entry.failed) {
      playing = { system: true };
      speakSystem(entry.display, entry.words, after);
      return;
    }

    ensureAudio();
    let buf = entry.buffer;
    if (!buf) {
      buf = audioCtx.createBuffer(1, entry.audio.length, entry.rate);
      buf.copyToChannel(entry.audio, 0);
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(entry.face ? faceVoiceIn(entry.weight) : entry.source === 'sound' ? soundIn() : voiceIn);
    if (entry.fresh) spokenSoFar = '';                  // a new speaker: a new caption
    caption.classList.toggle('is-murmur', murmuring);
    caption.classList.toggle('is-face', !!entry.face);

    const start = audioCtx.currentTime + 0.03;
    const plain = entry.face || entry.source === 'sound';      // faces and whistles skip the robot
    const cents = entry.cents + (ROBOT.on && !plain ? ROBOT.pitch : 0);   // the machine sits lower
    const rate = Math.pow(2, cents / 1200);
    let dbl = null;
    if (ROBOT.on && !plain) {                                         // the slightly-wrong copy of itself
      dbl = audioCtx.createBufferSource();
      dbl.buffer = buf;
      dbl.detune.value = cents + ROBOT.double.cents;
      dbl.connect(doubleIn);
      dbl.start(start + ROBOT.double.ms / 1000);
    }
    const duration = buf.duration / rate;                                  // detune also changes tempo
    if (cents || entry.ending) {
      // the base pitch; for Kokoro also a rise (question) or a settle (statement) at the end
      const d = src.detune;
      d.setValueAtTime(cents, start);
      if (entry.ending === 'question') {
        d.setValueAtTime(cents, start + duration * 0.66);
        d.linearRampToValueAtTime(cents + QUESTION_RISE, start + duration);
      } else if (entry.ending === 'statement') {
        d.setValueAtTime(cents, start + duration * 0.8);
        d.linearRampToValueAtTime(cents + STATEMENT_FALL, start + duration);
      }
      if (entry.waver) {
        const lfo = audioCtx.createOscillator(), depth = audioCtx.createGain();
        lfo.frequency.value = 4.6;
        depth.gain.value = entry.waver;
        lfo.connect(depth).connect(d);
        lfo.start(start);
        lfo.stop(start + duration + 0.1);
      }
    }

    // hard rule: one line at a time. Anything still sounding is cut before this starts.
    for (const s of live) { try { s.stop(); } catch (e) { /* already ended */ } }
    live.clear();
    if (synth && synth.speaking) synth.cancel();
    live.add(src);
    if (dbl) live.add(dbl);
    src.start(start);
    playing = { entry, src, dbl, start, duration, rate, shown: -1, armed: true, lastFire: 0 };
    startedSpeaking();
    // never hang on a stalled device, and never let a stalled sound start late on top of the next one
    const watchdog = setTimeout(() => {
      for (const s of [src, dbl]) if (s) { try { s.stop(); } catch (e) { /* already ended */ } }
      src.onended();
    }, (duration + 3) * 1000);
    src.onended = () => {
      clearTimeout(watchdog);
      live.delete(src);
      if (dbl) live.delete(dbl);
      if (!playing || playing.src !== src) return;
      after();
    };
  }

  // every frame while it talks: light the network from the voice itself
  function followVoice(now) {
    const p = playing;
    ttsAnalyser.getFloatTimeDomainData(ttsBuf);
    let sum = 0;
    for (let i = 0; i < ttsBuf.length; i++) sum += ttsBuf[i] * ttsBuf[i];
    const lvl = clamp((20 * Math.log10(Math.sqrt(sum / ttsBuf.length) + 1e-8) + 50) / 34, 0, 1);
    speakEnv = Math.max(speakEnv, lvl);
    mouthLvl = lvl;

    const elapsed = audioCtx.currentTime - p.start;
    const progress = clamp(elapsed / p.duration, 0, 1);
    // every syllable peak fires; loud ones fire a second neuron somewhere else
    if (p.armed && lvl > 0.5 && now - p.lastFire > 70) {
      p.armed = false;
      p.lastFire = now;
      const x = clamp(0.08 + 0.84 * progress + (Math.random() - 0.5) * 0.12, 0, 1);
      const face = !!p.entry.face;
      window.Neural.fireAt(x, (0.6 + 0.4 * lvl) * (face ? 0.6 : 1));
      if (lvl > 0.72 && !face) window.Neural.fireAt(clamp(x + (Math.random() - 0.5) * 0.6, 0, 1), 0.6);
    }
    if (lvl < 0.42) p.armed = true;

    // caption: exact word times when ElevenLabs gave them, otherwise by length
    const words = p.entry.words;
    let k = 0;
    if (words.length && words[0].t !== undefined) {
      const at = elapsed * p.rate;                    // word times are in the unshifted audio's clock
      while (k < words.length - 1 && (words[k + 1].t === undefined || words[k + 1].t <= at + 0.05)) k++;
    } else {
      while (k < words.length - 1 && words[k].end < progress + 0.04) k++;
    }
    if (k > p.shown) {
      p.shown = k;
      showSpoken(words.slice(0, k + 1).map((x) => x.w).join(' '));
    }
  }

  // ---- 3. last resort: the system voice
  function pickSysVoice() {
    const voices = synth.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
    for (const name of SYS_VOICE_PREFS) {
      const v = voices.find((x) => x.name.startsWith(name));
      if (v) return v;
    }
    return voices[0] || null;
  }
  if (synth) {
    sysVoice = pickSysVoice();
    synth.addEventListener('voiceschanged', () => { sysVoice = pickSysVoice(); });
  }

  function speakSystem(text, words, done) {
    for (const s of live) { try { s.stop(); } catch (e) { /* already ended */ } }
    live.clear();
    if (!synth || !text) { done(); return; }
    let said = -1, timers = [], gotBoundary = false, finished = false;
    const sayWord = (k) => {
      if (k <= said || k >= words.length) return;
      said = k;
      const progress = words.length > 1 ? k / (words.length - 1) : 0.5;
      window.Neural.fireAt(clamp(0.08 + 0.84 * progress + (Math.random() - 0.5) * 0.12, 0, 1), 0.8);
      speakEnv = Math.max(speakEnv, 0.8);
      showSpoken(words.slice(0, k + 1).map((x) => x.w).join(' '));
    };
    const u = new SpeechSynthesisUtterance(text);
    if (sysVoice) u.voice = sysVoice;
    u.lang = sysVoice ? sysVoice.lang : LANG;
    u.rate = SYS_RATE;
    u.pitch = SYS_PITCH;
    u.onstart = () => {
      startedSpeaking();
      let t = 0;
      words.forEach((x, k) => {
        timers.push(setTimeout(() => { if (!gotBoundary) sayWord(k); }, t));
        t += (110 + x.w.length * 58) / SYS_RATE;
      });
    };
    u.onboundary = (e) => {
      if (e.name && e.name !== 'word') return;
      gotBoundary = true;
      let k = 0;
      while (k + 1 < words.length && words[k + 1].i <= e.charIndex) k++;
      sayWord(k);
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      done();
    };
    u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
  }

  // ---------------------------------------------------------------- speaking
  function enqueue(entry) {
    pendingUtterances++;
    entry.id = nextId++;
    if (freshNext) { entry.fresh = true; freshNext = false; }
    entry.words = splitWords(entry.display);
    queue.push(entry);
    if (entry.source === 'eleven') requestEleven(entry);
    else if (entry.source === 'sound') renderSound(entry);
    else requestKokoro(entry);
    pump();
  }

  // one sentence from Claude, tags and all
  function speak(raw) {
    const text = raw.trim();
    if (!text) return;
    if (eleven.usable) {
      elevenBuf.push(text);
      const min = elevenSent === 0 ? ELEVEN_FIRST_CHARS : ELEVEN_MIN_CHARS;
      if (elevenBuf.join(' ').length >= min) flushEleven();
      return;
    }
    speakKokoro(text);
  }

  function flushEleven() {
    if (!elevenBuf.length) return;
    const ttsText = elevenBuf.join(' ');
    elevenBuf = [];
    const display = stripTags(ttsText);
    if (!display && !/\[/.test(ttsText)) return;
    elevenSent++;
    enqueue({ source: 'eleven', ttsText, display, cents: 0, waver: 0, ending: null, gap: ELEVEN_GAP, cache: fixedLine });
  }

  // Kokoro has no tags: translate them into pitch, pace and pauses
  function speakKokoro(raw) {
    let text = raw;
    const cue = /^\[(\w+)[^\]]*\]\s*/.exec(text);
    if (cue) {
      const t = TAG_TONE[cue[1].toLowerCase()];
      if (t) lastTone = t;
    }
    text = stripTags(text);
    if (!text || !/\w/.test(text)) return;
    const tone = DELIVERY[lastTone] || DELIVERY.plain;

    const parts = text.split(/\s*(?:—|–|--)\s*/).filter((s) => s.trim());
    parts.forEach((part, j) => {
      const last = j === parts.length - 1;
      let ending = null, gap = PAUSE_DASH;
      if (last) {
        if (/(\.\.\.|…)["'”’)]*$/.test(part)) gap = PAUSE_ELLIPSIS;
        else if (/\?["'”’)]*$/.test(part)) { gap = tone.gap * 0.85; ending = 'question'; }
        else { gap = tone.gap; ending = 'statement'; }
      }
      enqueue({
        source: 'kokoro',
        display: last ? part : part + ' —',
        ttsText: last ? part : part.replace(/[,;:]?$/, ','),
        cents: tone.cents, speed: tone.speed, waver: tone.waver || 0, ending, gap,
      });
    });
  }

  function utteranceDone() {
    pendingUtterances = Math.max(0, pendingUtterances - 1);
    if (pendingUtterances === 0 && streamDone) doneSpeaking();
  }

  // the first words of a reply exist: stop reacting to the mic (it would hear itself)
  function startReply() {
    if (replyStarted) return;
    replyStarted = true;
    if (window.NeuralVoice) window.NeuralVoice.mute(true);
  }

  // the first sound actually leaves the speakers: thinking becomes speaking
  function startedSpeaking() {
    if (spoke) return;
    spoke = true;
    if (others) others.postMessage('speak');      // another tab of Neural goes quiet
    window.Neural.think(false);
    setState('speaking', 'speaking');
  }

  // hand complete sentences to the voice as soon as they arrive
  function flushSentences(final) {
    const re = /[^.!?…]+[.!?…]+["'”’)\]]*(\s+|$)/g;
    let m, used = 0;
    while ((m = re.exec(pending))) {
      if (!final && !m[1]) break;             // sentence end not yet confirmed by a following space
      speak(m[0]);
      used = re.lastIndex;
    }
    pending = pending.slice(used);
    if (final) {
      if (pending.trim()) speak(pending);
      pending = '';
      flushEleven();
    }
  }

  function doneSpeaking() {
    if (murmuring) { endMurmur(); return; }
    quiet();
    if (!on) { setState('idle', 'talk to it'); return; }
    if (brainOffline) {
      brainOffline = false;
      stop();
      setState('blocked', 'brain offline');
      return;
    }
    window.Neural.setVoice(0);
    restCaption(9000);
    relistenTimer = setTimeout(listen, 450);   // let the room go quiet before listening again
  }

  // ---------------------------------------------------------------- listening
  function listen() {
    if (!on) return;
    clearTimeout(relistenTimer);
    window.Neural.think(false);
    if (window.NeuralVoice) window.NeuralVoice.mute(false);
    setState('listening', 'listening');

    if (!Rec) return;                         // loudness only: lights up, can't understand words
    rec = new Rec();
    rec.lang = LANG;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';

    rec.onresult = (e) => {
      quiet();                                // someone is talking: no murmurs
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      showHeard((finalText + ' ' + interim).trim(), false);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        stop();
        setState('blocked', 'mic blocked');
      } else if (e.error === 'network') {
        console.warn('[neural] speech recognition needs an internet connection (Chrome sends audio to Google)');
      }
    };
    rec.onend = () => {
      rec = null;
      if (!on || state !== 'listening') return;
      const text = finalText.trim();
      if (text) ask(text);
      else relistenTimer = setTimeout(listen, 150);
    };
    // hand recognition the mic devices.js chose (the computer's own), not Chrome's
    // default input, which can be a nearby iPhone. Older Chrome ignores the track.
    const track = window.NeuralVoice && window.NeuralVoice.track;
    try {
      if (track && track.readyState === 'live') rec.start(track); else rec.start();
    } catch (err) {
      try { rec.start(); } catch (err2) { relistenTimer = setTimeout(listen, 400); }
    }
  }

  // ---------------------------------------------------------------- thinking
  async function ask(text) {
    showHeard(text, true);
    history.push({ role: 'user', content: text });
    quiet();
    fixedLine = false;
    setState('thinking', 'thinking');
    window.Neural.think(true);
    reply = ''; pending = ''; streamDone = false; elevenBuf = []; elevenSent = 0;
    replyStarted = false; spoke = false;
    spokenSoFar = ''; lastTone = 'plain';
    setCaption('', true);

    let msgs = history.slice(-MAX_TURNS);
    while (msgs.length && msgs[0].role !== 'user') msgs = msgs.slice(1);

    fetchCtl = new AbortController();
    try {
      const res = await fetch('/api/talk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: msgs }),
        signal: fetchCtl.signal,
      });
      if (!res.ok || !res.body) throw new Error(`server ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          if (block.startsWith('data: ')) handleEvent(JSON.parse(block.slice(6)));
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.warn('[neural] no brain:', err, '— is the page served by ./run.sh?');
      failWith("[sarcastic] I can't reach my brain. [sighs] Classic.");
      return;
    }
    endOfReply();
  }

  function handleEvent(ev) {
    if (ev.t) {
      startReply();
      reply += ev.t;
      pending += ev.t;
      flushSentences(false);
    } else if (ev.error) {
      const lines = {
        no_key: "[sarcastic] My brain isn't connected yet.",
        bad_key: '[sarcastic] The key to my brain was refused.',
        offline: "[sarcastic] I can't reach my brain. [sighs] Classic.",
        rate_limited: '[sighs] Too many thoughts at once... ask me again.',
      };
      console.warn('[neural] server error:', ev.error, ev.error === 'no_key' ? '— add ANTHROPIC_API_KEY to .env and restart ./run.sh' : '');
      // a missing or refused key won't fix itself: say it once, then stop listening
      if (ev.error === 'no_key' || ev.error === 'bad_key') brainOffline = true;
      failWith(lines[ev.error] || '[calm] Something in me went quiet.');
    } else if (ev.refusal && !reply) {
      failWith("[sarcastic] I'd rather not think about that.");
    }
  }

  function failWith(line) {
    history.pop();                            // don't keep a question it never answered
    startReply();
    reply = '';
    streamDone = true;
    pending = line;
    flushSentences(true);
  }

  function endOfReply() {
    flushSentences(true);
    if (reply.trim()) history.push({ role: 'assistant', content: reply.trim() });
    streamDone = true;
    if (!replyStarted) listen();              // nothing came back
    else if (pendingUtterances === 0) doneSpeaking();
  }

  // ---------------------------------------------------------------- meter + voice-follow loop
  function meterLoop(now) {
    requestAnimationFrame(meterLoop);
    mouthLvl = 0;
    if (playing && playing.src) followVoice(now);
    // the faces' mouths move with Neural's voice (only its voice, not the visitor's)
    // (when a face speaks, only that face's mouth moves)
    const who = playing && playing.entry ? playing.entry.who || 0 : 0;
    window.Neural.setMouth(state === 'speaking' ? (playing && playing.src ? mouthLvl : speakEnv) : 0, who);
    speakEnv *= 0.9;
    if (state === 'speaking') window.Neural.setVoice(speakEnv * (murmuring ? 0.5 : 1));
    const level = state === 'speaking' ? speakEnv
      : state === 'thinking' ? 0.25 + 0.2 * Math.sin(now / 120)
      : (window.NeuralVoice ? window.NeuralVoice.level : 0);
    for (let k = 0; k < bars.length; k++) {
      const h = clamp(level * 1.5 - Math.abs(k - 2) * 0.18 + Math.random() * 0.12 * level, 0.15, 1);
      bars[k].style.setProperty('--h', h.toFixed(2));
    }
    btn.style.setProperty('--voice', level.toFixed(3));
  }

  // ---------------------------------------------------------------- on / off
  async function start() {
    if (on) return;
    if (murmuring) hush();
    on = true;
    setState('starting', 'waking…');
    ensureAudio();                            // inside the click, so audio is allowed to play
    initTTS();
    window.Neural.showFaces(true);
    if (synth) synth.cancel();
    const ok = window.NeuralVoice ? await window.NeuralVoice.start() : false;
    if (!ok && !Rec) { on = false; setState('blocked', 'mic blocked'); return; }
    if (!Rec) console.warn('[neural] this browser has no speech recognition (use Chrome) — it will light up but not answer');
    listen();
  }

  // stop whatever it is doing (listening, thinking, speaking) without switching off
  function hush() {
    clearTimeout(relistenTimer);
    clearTimeout(pauseTimer);
    if (rec) { const r = rec; rec = null; r.onend = null; try { r.abort(); } catch (e) { /* already stopped */ } }
    if (fetchCtl) { fetchCtl.abort(); fetchCtl = null; }
    for (const s of live) { try { s.stop(); } catch (e) { /* already ended */ } }
    live.clear();
    playing = null;
    queue.length = 0;
    elevenBuf = [];
    pauseUntil = 0;
    if (synth) synth.cancel();
    pendingUtterances = 0;
    murmuring = false;
    fixedLine = false;
    freshNext = false;
    caption.classList.remove('is-murmur', 'is-face');
    window.Neural.think(false);
  }

  function stop() {
    on = false;
    hush();
    window.Neural.setVoice(0);
    window.Neural.showFaces(false);
    if (window.NeuralVoice) window.NeuralVoice.stop();
    showHeard('', false);
    restCaption(2500);
    setState('idle', 'talk to it');
  }

  // speak a fixed line (tags allowed) without asking Claude
  function sayLine(text) {
    ensureAudio();
    fixedLine = true;                         // scripted: the server keeps the audio
    reply = ''; streamDone = false; replyStarted = false; spoke = false;
    spokenSoFar = ''; lastTone = 'plain'; elevenBuf = []; elevenSent = 0;
    setState('thinking', 'thinking');
    startReply();
    pending = String(text);
    streamDone = true;
    flushSentences(true);
  }

  // a face has just been woven in: it greets them, then listens
  async function welcome(n) {
    const line = nextWelcome(n > 1 ? 'more' : 'first');
    history.push({
      role: 'user',
      content: n > 1
        ? '(Someone new has just let you take their picture. Their face is now woven into you, and the faces before theirs are fading.)'
        : '(The visitor has just let you take their picture. Their face is now woven into you.)',
    });
    history.push({ role: 'assistant', content: line });
    const wasOn = on;
    if (wasOn || murmuring) hush();
    else {
      on = true;
      initTTS();
      window.Neural.showFaces(true);
    }
    sayLine(line);
    if (!wasOn && window.NeuralVoice) {
      const ok = await window.NeuralVoice.start();
      if (window.NeuralVoice.mute) window.NeuralVoice.mute(state === 'speaking' || state === 'thinking');
      if (!ok && !Rec) {
        // it can't hear them: let it finish the line, then say so
        const after = () => (state === 'speaking' || state === 'thinking')
          ? setTimeout(after, 300) : (stop(), setState('blocked', 'mic blocked'));
        after();
      }
    }
  }

  // ---------------------------------------------------------------- murmurs
  function quiet() {
    nextMurmurAt = performance.now() + MURMUR_QUIET[0] + Math.random() * (MURMUR_QUIET[1] - MURMUR_QUIET[0]);
  }

  // the bag of idle noises: shuffled, emptied one by one, refilled (never the
  // same noise twice in a row across a refill)
  let noiseBag = [], lastNoise = null, noisesSinceTalk = 0;
  function nextNoise() {
    if (!noiseBag.length) {
      noiseBag = NOISES.slice();
      for (let i = noiseBag.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [noiseBag[i], noiseBag[j]] = [noiseBag[j], noiseBag[i]];
      }
      if (noiseBag[noiseBag.length - 1] === lastNoise) noiseBag.unshift(noiseBag.pop());
    }
    lastNoise = noiseBag.pop();
    return lastNoise;
  }
  function noiseScript(kind) {
    return kind.startsWith('[') ? [['neural', kind]] : [['sound', kind]];
  }

  function murmur(only, script) {
    const pool = window.NEURAL_MURMURS || [];
    const speakers = script ? [] : window.Neural.pickSpeakers(2);
    const voices = tts.failed ? 0 : speakers.length;    // no on-device voice: Neural alone
    const need = (m) => (m.some((t) => t[0] === 'b') ? 2 : m.some((t) => t[0] === 'a') ? 1 : 0);
    let lines;
    if (script) lines = script;                        // an idle noise, not a murmur
    else {
      // spoken murmurs only: the noises have their own turns now
      const words = (m) => m.some((t) => t[0] !== 'sound' && /[a-z]/i.test(t[1].replace(/\[[^\]]*\]/g, '')));
      let options = pool.map((m, i) => i).filter((i) => need(pool[i]) <= voices && words(pool[i]));
      // take turns: Neural alone, then the faces talking back, then alone again
      if (voices > 0 && only === undefined) {
        const wantFaces = lastMurmurSolo;
        const turn = options.filter((i) => (need(pool[i]) > 0) === wantFaces);
        if (turn.length) options = turn;
      }
      if (only !== undefined) options = [only];
      const fresh = options.filter((i) => !recentMurmurs.includes(i));
      if (fresh.length) options = fresh;
      if (!options.length) { quiet(); return; }
      const pickIdx = options[(Math.random() * options.length) | 0];
      lastMurmurSolo = need(pool[pickIdx]) === 0;
      recentMurmurs.push(pickIdx);
      if (recentMurmurs.length > Math.min(10, pool.length - 1)) recentMurmurs.shift();
      lines = pool[pickIdx];
    }

    // stop listening while it murmurs: the mic would write it down as the visitor
    clearTimeout(relistenTimer);
    if (rec) { const r = rec; rec = null; r.onend = null; try { r.abort(); } catch (e) { /* already stopped */ } }
    murmuring = true;
    if (others) others.postMessage('murmur');
    ensureAudio();
    initTTS();
    reply = ''; streamDone = false; replyStarted = false; spoke = false;
    spokenSoFar = ''; lastTone = 'plain'; elevenBuf = []; elevenSent = 0;
    startReply();
    const who = { a: speakers[0], b: speakers[1] };
    for (const sp of speakers) window.Neural.surface(sp.id, 14000);   // their faces come out to speak
    fixedLine = true;
    for (const [role, line] of lines) {
      freshNext = true;
      if (role === 'neural') {
        pending = line;
        flushSentences(true);
      } else if (role === 'sound') {
        flushSentences(true);
        enqueue({ source: 'sound', sound: line, display: '\u266A', ttsText: '', cents: 0, waver: 0, ending: null, gap: 350 });
      } else {
        const sp = who[role];
        if (!sp) continue;
        enqueue({
          source: 'kokoro', face: true, who: sp.id, weight: sp.weight,
          voice: FACE_VOICES[(sp.id - 1) % FACE_VOICES.length].voice,
          cents: FACE_VOICES[(sp.id - 1) % FACE_VOICES.length].cents,
          display: line, ttsText: line, speed: FACE_SPEED, waver: 0, ending: null, gap: 0,
        });
      }
      if (queue.length) queue[queue.length - 1].gap = Math.max(queue[queue.length - 1].gap, FACE_GAP);   // a beat between voices
    }
    fixedLine = false;
    freshNext = false;
    streamDone = true;
    if (pendingUtterances === 0) endMurmur();
  }

  function endMurmur() {
    murmuring = false;
    window.Neural.setVoice(0);
    restCaption(4000);
    quiet();
    if (on) relistenTimer = setTimeout(listen, 450);
    else setState('idle', 'talk to it');
  }

  // one Neural at a time: if the page is open in two tabs, they never talk over each other
  const others = 'BroadcastChannel' in window ? new BroadcastChannel('neural-voice') : null;
  if (others) {
    others.onmessage = () => {
      if (murmuring) { hush(); endMurmur(); }
      quiet();
    };
    others.postMessage('hello');            // a newly opened tab silences any older one's murmur
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && murmuring) { hush(); endMurmur(); }
  });

  // check every quarter second. Anything going on (Neural or a visitor talking,
  // any sound at the mic, the camera open, the page hidden, sound not yet
  // allowed) restarts the clock, so a murmur only comes after a full minute
  // of nothing at all.
  // Chrome only allows sound after a click, unless it was started with
  // --autoplay-policy=no-user-gesture-required (the installation's kiosk).
  let soundAllowed = false;
  try {
    const probe = new (window.AudioContext || window.webkitAudioContext)();
    soundAllowed = probe.state === 'running';
    probe.close();
  } catch (e) { /* no audio at all */ }

  setInterval(() => {
    if (murmuring) return;
    const busy = !(state === 'idle' || state === 'listening')
      || live.size > 0 || (synth && synth.speaking)
      || (window.NeuralVoice && window.NeuralVoice.active && window.NeuralVoice.level > 0.08)
      || document.body.dataset.capturing       // the prompt can wait open; murmurs only pause for the capture itself
      || document.hidden
      || (navigator.userActivation && !navigator.userActivation.hasBeenActive && !soundAllowed);
    if (busy) { quiet(); return; }
    if (performance.now() < nextMurmurAt) return;
    if (audioCtx && audioCtx.state !== 'running') { audioCtx.resume().catch(() => {}); quiet(); return; }
    // noise, noise, murmur, noise, noise, murmur...
    if (noisesSinceTalk < NOISES_PER_TALK) { noisesSinceTalk++; murmur(undefined, noiseScript(nextNoise())); }
    else { noisesSinceTalk = 0; murmur(); }
  }, 250);

  btn.addEventListener('click', () => (on ? stop() : start()));
  window.addEventListener('keydown', (e) => {
    if (document.body.dataset.cam) return;
    if ((e.key === 't' || e.key === 'T') && !e.metaKey && !e.ctrlKey && !e.altKey) on ? stop() : start();
  });

  // typed input, for testing without a microphone: NeuralTalk.ask('hello')
  window.NeuralTalk = {
    ask(text) { if (murmuring) hush(); on = true; ensureAudio(); initTTS(); window.Neural.showFaces(true); ask(String(text)); },
    // speak a fixed line (tags allowed) without asking Claude — for tuning the voice
    say(text) { sayLine(text); },
    // play a murmur now (index into NEURAL_MURMURS, or a random one) — for testing
    murmur(i) { murmur(i); },
    // hear one of its idle sounds now: 'whistle' or 'hum' — for testing
    // also takes '[sighs]', '[yawns]', '[exhales]', '[groans]', '[clears throat]' (or 'sigh', 'yawn'...)
    sound(kind) {
      kind = kind || 'whistle';
      if (murmuring) hush();                  // never on top of one already playing
      const tag = NOISES.find((n) => n === kind || n.includes(kind));
      if (tag && tag.startsWith('[')) { murmur(undefined, noiseScript(tag)); return; }
      ensureAudio(); initTTS();
      enqueue({ source: 'sound', sound: kind || 'whistle', display: '\u266A', ttsText: '', cents: 0, waver: 0, ending: null, gap: 350 });
    },
    // called by camera.js when a face is woven in (n: the how-manyth face)
    welcome(n) { welcome(n || 1); },
    get state() { return state; },
    get voice() {
      return { eleven: eleven.usable, elevenModel: eleven.model, kokoro: KOKORO_VOICE, kokoroReady: tts.ready, kokoroFailed: tts.failed };
    },
  };

  setState('idle', 'talk to it');
  requestAnimationFrame(meterLoop);
  // warm the fallback voice in the background so it's ready if it's ever needed
  setTimeout(initTTS, 1200);
  if (params.has('talk')) start();
})();
