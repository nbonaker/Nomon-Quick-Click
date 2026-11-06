# Nomon-One-Click

## Run locally

From this directory:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the OneClick keyboard](http://127.0.0.1:8000/html/oneclick.html). The browser uses the shared JavaScript engine directly; Node is not needed to use the page. The normal page still uses the existing remote prediction services and needs those services to respond.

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
