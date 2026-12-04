# Nomon-One-Click

## Run locally

From this directory:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the OneClick keyboard](http://127.0.0.1:8000/html/oneclick.html). The browser uses the shared JavaScript engine directly; Node is not needed to use the page. QuickClick opens a WebSocket to `wss://textslinger.imagineville.org:8443/api/v1/ws` and uses the `subword` model for both letter-clock initialization and word predictions. Open [QuickClick with ngram](http://127.0.0.1:8000/html/oneclick.html?model=ngram) to switch models, or [QuickClick with the legacy API](http://127.0.0.1:8000/html/oneclick.html?api=legacy) for comparison. These parameters also work at the PHP site root.

Each click sends one word request with the current word’s click likelihoods, a 0.5 mixture, up to 200 candidates and zero insertion and deletion probabilities. Exact-length words appear in Finish the word. Longer words appear under the next letter. Committing or undoing refreshes predictions for the resulting text.

Apache serves the keyboard at `https://quickclick.imagineville.org/`. The browser connects directly to TextSlinger for predictions. In the JSON configuration passed to `textslinger-server` with `--config`, add `"https://quickclick.imagineville.org"` to the top-level `allowed_origins` list, preserve any existing entries, and restart the prediction service. To use the local keyboard against that same service, also add `"http://127.0.0.1:8000"`.

For a different prediction server, set `DEFAULT_SERVER` in [the TextSlinger transport](js/oneclick/textslinger-transport.mjs) to its HTTP(S) origin. The bundled [PredictionClient](js/oneclick/vendor/textslinger/client.mjs) comes from textslinger-server’s `textslinger_server/web/client.js`.

## Shared algorithm module

See [the engine API and architecture](js/oneclick/engine/README.md) for browser/Node imports, events, snapshots, preserved behavior, and future simulator integration.

```sh
npm test                 # deterministic parity/unit tests, no installation needed
npm run example:engine   # run a click/prediction example in Node
```

For the real-browser smoke test, install the development dependency and browser:

```sh
npm install
npx playwright install chromium
npm run test:browser
```

The smoke test uses fixed prediction responses; it works independently of the remote language-model services.

The engine also has a [Node JSON-lines worker](js/oneclick/engine/README.md#pythonnode-worker) for the Python client in the sibling simulator repository. The worker uses the same engine module and is included in `npm test`; it is not part of the browser runtime.
