# Mandarin offline test

Try two on-device Mandarin experiments: a speech benchmark for short phrases and a Role Play assessment for typed replies. Both are static pages. No build, server API, analytics, GPU or cross-origin isolation. The speech benchmark uses a single WebAssembly worker, not browser speech recognition.

## [Role Play assessment](https://jduudle.github.io/mandarin-offline-test/assessment/)

This text experiment uses **all 18 turns from Mandarin Moo’s three Role Play stories**. Pick a turn to see who’s speaking, the Mandarin prompt in text and the app’s **Your Move**. After the first turn, expand **Earlier lines and moves** for context. On **Shopping · 5**, for example, the shop assistant asks who the shirt is for after reducing the price from 100 to 80 yuan. Try naming Li You, then change the recipient and compare the results.

The baseline looks for topical cues and gives only a joint result. Rules and Hybrid check the answer and the move separately; both checks must pass. An uncertain result means the method couldn't tell. Hybrid adds a small local classifier on five turns. Each reply is scored separately, without a saved name or previous answers. The methods can miss refusals, confuse speakers or accept the wrong price. This comparison does not establish accuracy or reproduce online grading.

No recordings, microphone or speech download are needed. Replies stay in memory. Leave out personal information. After loading, try new replies with the connection off. To reopen offline, wait for **Role Play saved for offline use** first. Browser storage can be evicted. The speech test has its own cache: visit it separately while online. If an earlier version of Role Play appears, reconnect, let the update download and reload the assessment.

## Try the speech benchmark

1. In a recent Safari or Chrome, open the HTTPS site in a normal tab. Tap **Download & load**. The page shell is cached automatically; only missing files are downloaded on request. If a transfer fails, retrying reuses any verified file already saved.
2. Wait for **Offline ready**. Tap **Record**, allow microphone access and wait for **Recording**. Say `你好，今天天气很好。` and tap **Stop & transcribe**. Capture stops automatically at 12 seconds. Keep the page visible.
3. Enable airplane mode, turn Wi-Fi off and repeat. Reopen the same URL in the same browser and tap **Load from device** to measure cached startup.

Only app files and model assets are stored. Audio and text stay in memory. The browser may evict site data; if that happens, reconnect and download again. Use a recent iOS version with AudioWorklet, WebAssembly SIMD, gzip DecompressionStream, service workers and Cache Storage. Desktop Chrome tests are not physical iPhone or Safari results.

## What the numbers mean

- The initial sizes show the expected compressed sizes in decimal MB. Progress counts bytes loaded from both the device and the network, not just downloaded bytes. Counts exclude the page shell, headers and network overhead.
- Each download (or cached read) runs from request to last byte, separately from integrity checks and cache writes. On retry, first verified download times stay visible separately from current timings until you reload the page. Initialization covers worker startup, decompression, WASM startup and opening the recognizer. Transcription measures dispatch to result after recording stops, including resampling and decoding.
- The Apache-2.0 Mandarin Zipformer 14M int8 files are smaller than the small Chinese Zipformer CTC int8 alternative (~26.3 MB before packing) and multilingual Whisper Tiny quantized encoder + merged decoder (~40.9 MB). This tests size and latency, not production accuracy. Expect missing punctuation, substitutions or repeated characters.

## Run and check locally

Serve `docs/` at `/mandarin-offline-test/` on localhost, for example from the repository root:

```sh
root=$(mktemp -d)
ln -s "$PWD/docs" "$root/mandarin-offline-test"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$root"
```

Visit `http://127.0.0.1:8080/mandarin-offline-test/`. Run `node --test` with Node 22.7+ for asset, cache, progress, recording lifecycle and Role Play assessment tests. For an end-to-end check, use a fresh browser profile, follow the steps above with a nonidentifying phrase, then stop the server before reopening. Confirm repeated recognition, no requests carrying audio or text and no model downloads on cached runs. Also try denying the mic and retrying.

For Role Play, visit `http://127.0.0.1:8080/mandarin-offline-test/assessment/` directly and via the speech page. After both pages are cached, stop the server, reload, compare new replies and follow both links. Check that typing and comparing make no requests and that a reload clears the reply.

GitHub Pages source: `docs/`, with relative URLs. Bump the corresponding shell cache version in `docs/sw.js` or `docs/assessment/sw.js` when changing shell files. The assessment shell frames the self-contained demo to preserve its hash-pinned content security policy. Keep the demo with its [notice](docs/assessment/demo/NOTICE.txt).

For the speech benchmark, see [notices and pinned sources](docs/notices.txt). The model pack concatenates the int8 ONNX files and tokens in the listed order; both `.bin` files use gzip level 9. See [the asset manifest](docs/assets.js) for exact download sizes and SHA-256 hashes.
