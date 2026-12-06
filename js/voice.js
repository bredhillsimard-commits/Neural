/*
  Neural — voice loudness

  Measures the microphone and turns sound into neural activity. Nothing is
  recorded and nothing leaves the machine: only how loud the room is and the
  "brightness" of the sound.

    loudness   -> Neural.setVoice: the network grows restless while you talk
    onsets     -> each new syllable fires a neuron (Neural.fireAt)
    brightness -> spectral centroid picks where: dark sounds ("ooo") fire on
                  the left, bright hissy sounds ("sss") on the right

  The noise floor adapts, so a humming gallery doesn't keep it firing.
  converse.js drives this (start/stop) and mutes it while Neural is speaking,
  so it doesn't react to its own voice coming out of the speakers.

  window.NeuralVoice = { start(), stop(), mute(bool), level, active }
*/
(() => {
  'use strict';

  const ONSET_ON = 0.2;      // level a sound must reach to count as a new burst
  const ONSET_RESET = 0.1;   // level it must fall back under before the next one
  const ONSET_GAP = 95;      // ms, quicker than a syllable

  let ac = null, analyser = null, stream = null, raf = 0;
  let timeBuf, freqBuf;
  let listening = false, muted = false;
  let floor = -60, env = 0, armed = true, lastOnset = 0;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  async function start() {
    if (listening) return true;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    try {
      const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: false };
      stream = window.NeuralDevices
        ? await window.NeuralDevices.open('audio', audio)
        : await navigator.mediaDevices.getUserMedia({ audio });
      ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') await ac.resume().catch(() => {});
      analyser = ac.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.6;
      ac.createMediaStreamSource(stream).connect(analyser);    // analysed only, never played back
      timeBuf = new Float32Array(analyser.fftSize);
      freqBuf = new Float32Array(analyser.frequencyBinCount);
      floor = -60; env = 0; armed = true;
      listening = true;
      raf = requestAnimationFrame(loop);
      return true;
    } catch (err) {
      console.warn('[neural] microphone unavailable:', err);
      return false;
    }
  }

  function stop() {
    if (!listening) return;
    listening = false;
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (ac) ac.close().catch(() => {});
    ac = analyser = stream = null;
    env = 0;
    window.Neural.setVoice(0);
  }

  function mute(on) {
    muted = !!on;
    env = 0;
    armed = true;
  }

  function brightness() {
    analyser.getFloatFrequencyData(freqBuf);
    const binHz = ac.sampleRate / analyser.fftSize;
    const lo = Math.floor(120 / binHz), hi = Math.min(freqBuf.length - 1, Math.ceil(5000 / binHz));
    let num = 0, den = 0;
    for (let i = lo; i <= hi; i++) {
      const mag = Math.pow(10, freqBuf[i] / 20);
      num += mag * i * binHz;
      den += mag;
    }
    const centroid = den > 0 ? num / den : 1000;
    return clamp((Math.log(centroid) - Math.log(300)) / (Math.log(3200) - Math.log(300)), 0, 1);
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (!analyser || ac.state !== 'running' || muted) return;

    analyser.getFloatTimeDomainData(timeBuf);
    let sum = 0;
    for (let i = 0; i < timeBuf.length; i++) sum += timeBuf[i] * timeBuf[i];
    const db = 20 * Math.log10(Math.sqrt(sum / timeBuf.length) + 1e-8);

    // adaptive noise floor: drops quickly to silence, creeps up slowly to room noise
    floor = db < floor ? lerp(floor, db, 0.2) : lerp(floor, db, 0.0005);
    floor = clamp(floor, -90, -25);

    const raw = clamp((db - floor - 6) / 24, 0, 1);
    env = raw > env ? lerp(env, raw, 0.5) : lerp(env, raw, 0.08);   // fast attack, slow release
    window.Neural.setVoice(env);

    if (armed && raw > ONSET_ON && t - lastOnset > ONSET_GAP) {
      armed = false;
      lastOnset = t;
      const x = clamp(brightness() + (Math.random() - 0.5) * 0.15, 0, 1);
      window.Neural.fireAt(x, 0.65 + 0.35 * raw);
      if (raw > 0.55) window.Neural.excite(raw * 0.8);             // raised voices spread further
    }
    if (raw < ONSET_RESET) armed = true;
  }

  // browsers may hold audio until the first interaction
  const wake = () => { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); };
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);

  window.NeuralVoice = {
    start, stop, mute,
    get level() { return muted ? 0 : env; },
    get active() { return listening; },
    get track() { return stream ? stream.getAudioTracks()[0] : null; },   // the chosen mic, for speech recognition
  };
})();
