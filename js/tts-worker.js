/*
  Neural — on-device voice (Kokoro-82M), off the main thread so the network
  keeps animating smoothly while speech is generated. Everything loads from
  vendor/ (see scripts/fetch-voice.sh); nothing leaves the machine.

  in:  { type: 'load' }
       { type: 'speak', id, text, voice, speed }
  out: { type: 'progress', progress }            model download 0..100
       { type: 'ready' }
       { type: 'audio', id, samples, rate }      samples: Float32Array (transferred)
       { type: 'error', id?, error }
*/
import { KokoroTTS, env } from '../vendor/kokoro/kokoro.web.js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const VOICE_WARMUP = 'af_heart';
let loading = null;
let queue = Promise.resolve();       // generate one sentence at a time, in order

// onnxruntime's multi-threaded CPU pool stalls inside a worker; the GPU does the
// heavy lifting anyway, so keep the CPU side single-threaded
env.numThreads = 1;

async function create() {
  const progress_callback = (p) => {
    if (p && p.status === 'progress' && p.file && p.file.endsWith('.onnx')) {
      self.postMessage({ type: 'progress', progress: p.progress || 0 });
    }
  };
  let gpu = false;
  try { gpu = !!(self.navigator.gpu && await self.navigator.gpu.requestAdapter()); } catch (e) { gpu = false; }
  // GPU (WebGPU, fp32): ~3x faster than real time on Apple silicon.
  // CPU fallback (wasm, q8): works anywhere, but slower than real time.
  const tts = gpu
    ? await KokoroTTS.from_pretrained(MODEL, { dtype: 'fp32', device: 'webgpu', progress_callback })
    : await KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback });
  await tts.generate('Warm up.', { voice: VOICE_WARMUP });   // first run compiles the GPU kernels
  self.postMessage({ type: 'ready', device: gpu ? 'webgpu' : 'wasm' });
  return tts;
}

function load() {
  if (!loading) {
    loading = create();
    loading.catch((err) => { loading = null; self.postMessage({ type: 'error', error: String(err) }); });
  }
  return loading;
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'load') {
    load().catch(() => {});
  } else if (m.type === 'speak') {
    queue = queue.then(async () => {
      try {
        const tts = await load();
        const out = await tts.generate(m.text, { voice: m.voice, speed: m.speed });
        const samples = out.audio;
        self.postMessage({ type: 'audio', id: m.id, samples, rate: out.sampling_rate }, [samples.buffer]);
      } catch (err) {
        self.postMessage({ type: 'error', id: m.id, error: String(err) });
      }
    });
  }
};
