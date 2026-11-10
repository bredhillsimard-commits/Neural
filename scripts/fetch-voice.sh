#!/usr/bin/env bash
# Re-creates vendor/ (Kokoro-82M TTS, fully local). Run from anywhere.
# Pinned: kokoro-js 1.2.1 (bundles @huggingface/transformers 3.5.1 + phonemizer),
#         onnxruntime wasm files from @huggingface/transformers 3.5.1,
#         HF repo onnx-community/Kokoro-82M-v1.0-ONNX @ pinned commit.
set -e
cd "$(dirname "$0")/.."

KOKORO_VER=1.2.1
TRANSFORMERS_VER=3.5.1
HF_REV=1939ad2a8e416c0acfeecc08a694d14ef25f2231
HF_REPO=onnx-community/Kokoro-82M-v1.0-ONNX
JSD=https://cdn.jsdelivr.net/npm
HF=https://huggingface.co/$HF_REPO/resolve/$HF_REV

rm -rf vendor
mkdir -p vendor/kokoro vendor/ort "vendor/models/$HF_REPO/onnx" "vendor/models/$HF_REPO/voices"

# 1. kokoro-js browser bundle (self-contained: transformers.js + phonemizer inlined)
curl -fL "$JSD/kokoro-js@$KOKORO_VER/dist/kokoro.web.js" -o vendor/kokoro/kokoro.web.js

# 2. onnxruntime-web wasm runtime (matches transformers.js 3.5.1)
for f in ort-wasm-simd-threaded.jsep.mjs ort-wasm-simd-threaded.jsep.wasm; do
  curl -fL "$JSD/@huggingface/transformers@$TRANSFORMERS_VER/dist/$f" -o "vendor/ort/$f"
done

# 3. model files
M="vendor/models/$HF_REPO"
# model.onnx (fp32, ~310MB) runs on the GPU (WebGPU); model_quantized.onnx (q8) is the CPU fallback
for f in config.json tokenizer.json tokenizer_config.json onnx/model.onnx onnx/model_quantized.onnx; do
  curl -fL "$HF/$f" -o "$M/$f"
done
for v in af_heart af_bella af_nicole am_michael am_fenrir bf_emma bm_george bm_lewis; do
  curl -fL "$HF/voices/$v.bin" -o "$M/voices/$v.bin"
done

# 4. Patch the bundle so every URL is local (kokoro-js hard-codes CDN/HF URLs and
#    does not export transformers' `env`). Each pattern must match exactly once.
python3 -I - <<'PY'
p = "vendor/kokoro/kokoro.web.js"
s = open(p, encoding="utf-8").read()
subs = [
  # model path: default localModelPath "/models/" -> /vendor/models/ (derived from this file's URL)
  ('b="/models/",I={version:"3.5.1"',
   'b=new URL("../models/",import.meta.url).pathname,I={version:"3.5.1"'),
  # never fall back to huggingface.co
  ('allowRemoteModels:!0', 'allowRemoteModels:!1'),
  # transformers.js disables local models in browsers by default; enable them
  ('allowLocalModels:!(s||i)', 'allowLocalModels:!0'),
  # onnxruntime wasm default (jsdelivr) -> vendor/ort/
  ('`https://cdn.jsdelivr.net/npm/@huggingface/transformers@${n.env.version}/dist/`',
   '`${new URL("../ort/",import.meta.url).href}`'),
  # voice .bin files (hard-coded HF URL) -> vendor/models/.../voices/
  ('`https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/${e}.bin`',
   '`${new URL("../models/onnx-community/Kokoro-82M-v1.0-ONNX/voices/",import.meta.url).href}${e}.bin`'),
  # expose the onnxruntime thread count (the default stalls inside a web worker)
  ('const Mf={set wasmPaths(e){Wg.backends.onnx.wasm.wasmPaths=e},',
   'const Mf={set numThreads(e){Wg.backends.onnx.wasm.numThreads=e},get numThreads(){return Wg.backends.onnx.wasm.numThreads},set wasmPaths(e){Wg.backends.onnx.wasm.wasmPaths=e},'),
]
for a, b in subs:
    assert s.count(a) == 1, "patch target not found exactly once: " + a
    s = s.replace(a, b)
open(p, "w", encoding="utf-8").write(s)
PY

echo "Done."; du -sh vendor
