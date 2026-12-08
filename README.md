# Neural

Neural Knitting (first called "Warp & Weight"), a project for DART 441 – Culture of Images by Benjamin Redhill-Simard and Ryland Shields. The physical piece is a navy and cream machine-knit tapestry, worn as a scarf (~25 x 180 cm, double bed) patterned with a generated neural map: cell bodies, branching synapses, sparse static, 7–8 nodes with pixelated faces caught at 3–4 of them. The website runs the same network live: signals fire along the branches on a dark screen, endlessly. The scarf has weight and an end; the site has neither. Together they ask: what happens to a machine that has learned it exists?

## Running it

The site needs its local server (`server.py`): the conversation is relayed through it to Claude. Opening `index.html` directly from the folder won't work for the microphone or the conversation.

One-time setup is already done on this Mac (uv and a Python 3.12 `.venv` with the anthropic SDK). On a new machine:

1. Install uv (https://docs.astral.sh/uv/).
2. Create the environment and install the dependencies:

```
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
```

3. Download the fallback voice model once:

```
./scripts/fetch-voice.sh
```

This is the on-device fallback voice. It fills `vendor/` (~444MB): the Kokoro-82M full-precision model for the GPU, a smaller quantized fallback, the onnxruntime files and 8 voices. `vendor/` is gitignored; the script rebuilds it from pinned versions and patches the bundle to load everything locally.

4. API keys: copy `.env.example` to `.env` and fill in:
   - `ANTHROPIC_API_KEY` (required).
   - `ELEVENLABS_API_KEY` (optional): without it, Neural speaks with the on-device Kokoro voice.

   Never commit `.env`; it is gitignored. Optional overrides in `.env`:
   - `ELEVENLABS_MODEL` (default `eleven_v4_turbo`)
   - `ELEVENLABS_VOICE_ID` (default Adam, `pNInz6obpgDQGcFmaJgB`, a firm neutral American voice; Daniel, British, is `onwK4e9ZLuTAKqWW03F9`)
   - `ELEVENLABS_STABILITY` (default `1.0`, the flattest; lower is more expressive)

   Restart `./run.sh` after editing `.env`.

Start it with:

```
./run.sh
```

The startup line says which voice is active. Then open http://localhost:8441 in Chrome.

## Presenting (checklist)

1. Plug in the laptop and connect to the internet (speech recognition, Claude and ElevenLabs all need it).
2. In Terminal: `cd ~/Downloads/Neural && ./run.sh`. Leave it open; the startup line should say `voice: ElevenLabs (eleven_v4_turbo)`.
3. Quit Chrome fully (Cmd+Q), then start it with the kiosk command below, or open http://localhost:8441 and go full screen (Cmd+Ctrl+F).
4. If you did not use the kiosk command, click the page once: Chrome blocks sound until someone clicks.
5. Take a picture ("take my picture"); Neural greets the face and starts listening. Speak clearly, close to the laptop.

Keys: F a new face, T start or stop the conversation, Esc closes the photo prompt. Questions that work well are in `QUESTIONS.md`. Glitches can be turned off with `?glitch=off`. If ElevenLabs fails, the on-device voice takes over automatically.

## Installation (gallery)

This Chrome kiosk command opens full-screen, auto-allows the microphone and the camera (`--use-fake-ui-for-media-stream`) and starts the conversation:

```
open -a "Google Chrome" --args --kiosk --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required "http://localhost:8441/?talk"
```

`./run.sh` must already be running. Two things to know:

- Chrome's speech recognition needs an internet connection: it sends the audio to Google to transcribe it.
- Replies come from Claude via the Anthropic API, billed per use to the account that owns the key.
- Voicing costs extra: ElevenLabs lists about $0.08 per 1,000 characters via the API, and a typical reply is ~200 characters.

## Structure

- `index.html`
- `css/style.css`
- `fonts/` – bundled Instrument Serif and JetBrains Mono, SIL OFL licences included.
- `js/neural.js` – the network, generated from a fixed seed and drawn as a knit chart: one stitch per cell. The same map can later be exported as the knit chart.
- `js/voice.js` – microphone loudness becomes activity in the network. Nothing is recorded.
- `js/converse.js` – speech recognition, then the server, then a spoken reply; each spoken syllable fires a neuron. Also holds the `ROBOT` (voice effects) and `DELIVERY` (Kokoro fallback) tables.
- `js/camera.js` – the face: asks for the camera on launch, shows a live knitted mirror, and hands the frozen picture to the network.
- `js/tts-worker.js` – the fallback voice: Kokoro text-to-speech in a background worker. Runs on the GPU via WebGPU; falls back to the slower CPU path, and to the system voice if the model can't load.
- `vendor/` – the voice model and runtime, downloaded by `scripts/fetch-voice.sh`; not committed.
- `scripts/fetch-voice.sh` – downloads and patches `vendor/`.
- `voice-tests/` – local A/B voice samples; gitignored.
- `server.py` – serves the site, relays the conversation to Claude, relays speech to ElevenLabs, and never serves `.env`, `.py` or `.md` files.
- `persona.md` – Neural's character (the system prompt). Edit freely: it is re-read on every message, so no restart is needed. It also defines the audio tags (see Interaction); if you edit it, keep the tag instruction or replies will sound flat.
- `run.sh` – starts the server.
- `requirements.txt`

## Interaction

Move the cursor across the network to stimulate branches; click to fire a stronger signal.

Neural speaks first: whenever a face is woven in, it says one of a set of lines, picked at random without repeats (the `WELCOME` lists at the top of `js/converse.js`) and then starts listening, with no button press. The "talk to it" button (or the T key) also starts or stops a spoken conversation. While you talk, your voice lights the network. While it composes a reply, signals race through it. While it speaks, each word fires a neuron and the words appear under the title.

Neural's voice is ElevenLabs. Claude writes each sentence with an audio tag (`[calm]` by default, `[curious]`, `[excited]`, and `[sarcastic]` for at most one sentence a reply, plus a rare `[sighs]` or `[laughs]`); ElevenLabs performs them, and the page never shows them. The synapses fire on the actual peaks of the voice, and captions follow ElevenLabs' word timings.

In the browser the voice passes through a machine effects chain: a strong metallic comb and ring modulation (the main robot colour), soft-clip drive plus a slice of 5-bit crush, band-limited with highpass and lowpass filters; only slightly pitched down (about 1.6 semitones), with a faint tight double and a small dry room, so it sounds mechanical rather than eerie. Tune it in the `ROBOT` table at the top of `js/converse.js`; `?fx=off` plays the voice dry.

Fallback chain: ElevenLabs, then Kokoro on the GPU (the tags are translated into pitch, pace and pauses; `?voice=` picks the Kokoro voice: `af_heart` (default), `af_bella`, `af_nicole`, `am_michael`, `am_fenrir`, `bf_emma`, `bm_george`, `bm_lewis`), then the system voice. `?voice=` combines with `?talk`, e.g. `?talk&voice=bm_lewis`.

Murmurs: after at least a minute (60 to 75 seconds) of complete quiet (nobody talking, no sound at the mic, Neural silent, the camera closed), the web talks to itself. A short scripted exchange plays: Neural and one or two of the faces it holds, or Neural alone before anyone has given a face. The faces speak with the free on-device Kokoro voices, cold, slow and flat: `am_michael` (the flattest American voice) and `af_heart` pitched down to match, alternating per person with small pitch offsets (`FACE_VOICES` in `js/converse.js`). They have a faint metallic edge, sit quieter and further back than Neural, and get rougher the more they have faded. Voices never overlap: each waits for the last to finish, with a second of silence between speakers, and if the page is open in two tabs only one speaks. Only the speaking face's mouth moves, and its caption is dimmer and in italics. Murmurs stop the moment someone talks, takes a picture or presses "talk to it". The lines are in `js/murmurs.js` (written to be edited); the timing is `MURMUR_QUIET` in `js/converse.js`. For testing, `NeuralTalk.murmur()` plays one now (or `NeuralTalk.murmur(3)` a specific one).

Credits: Neural's scripted lines (welcomes and murmurs) are voiced by ElevenLabs once, and the server keeps the audio in `.voice-cache/` (gitignored, never served) and replays it from then on at no cost. Live replies to visitors are never cached. Delete the folder to re-voice everything, for example after changing the voice.

Typical time from the visitor finishing a sentence to Neural's first word is about 4 seconds, mostly Claude composing.

The face: on launch the page asks for the camera and shows a live knitted (32x40 stitch) mirror. Taking the picture ("take my picture") is a short sequence:

1. Live scan: target brackets, a scan line and a live readout.
2. A 3, 2, 1 countdown under a scanner sound (a buzzing head sweeping back and forth, with data chatter), then a flash and a two-tone lock-on. The camera turns off at that moment.
3. The frozen face stays visible exactly as captured while a single yellow scan band passes down over it (with a stepped flatbed-scanner sound) and the readout counts rows and types out what is happening, ending in "stored nowhere · gone when the page closes".
4. The panel fades and the face surfaces in the network immediately, even before the conversation starts.

Every face taken is kept (up to 6). The newest is whole; each time someone new is added, every older face fades further, losing light and stitches, until the oldest is let go (`PEOPLE_MAX`, `PEOPLE_FADE` in `js/neural.js`). The faces drift along the axons behind the branches, surfacing stitch by stitch and coming apart in yellow: one or two at a time when nobody is talking, up to three during a conversation, with newer faces surfacing more often. While Neural speaks, the faces' mouths move with its voice: the mouth is found automatically (the darkest band in the lower face) and the "jaw" drops by up to 3 stitches with the loudness of Neural's voice, not the visitor's. Tune it with `MOUTH_MAX` in `js/neural.js`. The "new face" button (or F) adds the next visitor; the prompt opens on every launch.

Privacy: the face stays in the page's memory only. It is never uploaded, saved, or sent to the server or Claude, and it is gone when the page closes. This is deliberate: in a piece about faces taken without consent, this one is given.

What does leave the machine: the visitor's speech is transcribed by Chrome via Google; the conversation text goes to Anthropic; and Neural's replies (its own text, not the visitor's face or voice) go to ElevenLabs to be voiced. The face never leaves the page.

The asset links in `index.html` carry `?v=N` version tags. Bump them after editing CSS or JS so browsers don't show a cached copy.

Planned: exporting the network as the knit chart for the scarf.

## Notes

`server.py` sends cross-origin isolation headers (COOP/COEP), so anything the page loads must stay same-origin (no CDN links).

## Roles

- Ben – writing, web design.
- Ryland – knitting, graphic design, documentation.
