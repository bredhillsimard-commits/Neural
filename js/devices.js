/*
  Neural — which camera and microphone to use

  On a Mac, asking for "a camera" wakes Continuity Camera, and a nearby iPhone
  can become the default camera and microphone. This prefers the machine's own
  devices and only falls back to a phone when there is nothing else.

    ?cam=<text>   use the camera whose name contains <text> (e.g. ?cam=logitech)
    ?mic=<text>   same for the microphone (e.g. ?mic=usb)

  Device names are only visible after permission is granted, so the first
  request takes whatever the browser offers; if that turns out to be a phone,
  the stream is swapped for a built-in device straight away.

  window.NeuralDevices.open(kind, constraints) -> MediaStream
    kind: 'video' | 'audio'; constraints: the usual track constraints
*/
(() => {
  'use strict';

  const PHONE = /iphone|ipad|continuity|phone/i;
  const BUILT_IN = /built-?in|facetime|macbook|internal/i;
  const params = new URLSearchParams(location.search);
  const wanted = { video: params.get('cam'), audio: params.get('mic') };
  const devKind = { video: 'videoinput', audio: 'audioinput' };

  function pick(devices, kind) {
    const list = devices.filter((d) => d.kind === devKind[kind] && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
    const want = wanted[kind];
    if (want) {
      const hit = list.find((d) => d.label.toLowerCase().includes(want.toLowerCase()));
      if (hit) return hit;
      console.warn(`[neural] no ${kind} device matching "${want}"; available:`, list.map((d) => d.label));
    }
    return list.find((d) => BUILT_IN.test(d.label))
      || list.find((d) => !PHONE.test(d.label))
      || null;
  }

  const req = (kind, c, id) => navigator.mediaDevices.getUserMedia(
    kind === 'video'
      ? { video: id ? { ...c, deviceId: { exact: id } } : c, audio: false }
      : { audio: id ? { ...c, deviceId: { exact: id } } : c, video: false });

  async function open(kind, constraints = {}) {
    // if permission was already given, names are visible: go straight to the right device
    let devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    let best = devices.some((d) => d.label) ? pick(devices, kind) : null;
    if (best) {
      try { return await req(kind, constraints, best.deviceId); } catch (_) { /* fall through */ }
    }

    const stream = await req(kind, constraints);
    const track = kind === 'video' ? stream.getVideoTracks()[0] : stream.getAudioTracks()[0];
    const got = track ? track.label : '';
    devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    best = pick(devices, kind);
    const settingsId = track && track.getSettings ? track.getSettings().deviceId : '';
    const wrong = best && best.deviceId !== settingsId && (PHONE.test(got) || wanted[kind]);
    if (!wrong) return stream;

    try {
      const better = await req(kind, constraints, best.deviceId);
      stream.getTracks().forEach((t) => t.stop());
      console.info(`[neural] ${kind}: using "${best.label}" instead of "${got}"`);
      return better;
    } catch (_) {
      return stream;
    }
  }

  window.NeuralDevices = { open };
})();
