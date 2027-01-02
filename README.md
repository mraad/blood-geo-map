# blood-geo-map

A map that finds the time zone of 100,000, 500,000 or 1,000,000 points in the browser, without a server for the geometry.

![The map after the search: each point has the color of its zone](docs/app.png)

[Where did the gray points go?](https://thunderheadxpler.blogspot.com/2026/12/finding-time-zone-of-million-points-in.html) Most fall at sea, outside the polygons in this time-zone dataset.

- `engine/`: [`geo`](https://github.com/mraad/blood-geo) 0.5.2 and a small GeoParquet reader in Blood, as WebAssembly. It runs in a Web Worker.
- `panel/`: the controls and the splash screen, drawn by Blood's own `ui` package, also as WebAssembly.
- `web/`: ArcGIS Maps SDK for JavaScript 5.2 from its CDN. A `ParquetLayer` draws the zones, and `points.js` draws the points in WebGL.

## Run it

```sh
tools/build.sh                                 # needs Blood 0.0.28 and a wasm-ld
uv run tools/data.py POLYGONS POINTS           # makes web/data/ from two GeoParquet files
python3 tools/serve.py                         # http://127.0.0.1:8765/, Ctrl-C stops it
```

The server must answer `Range` requests, because the `ParquetLayer` reads parts of the file. `python3 -m http.server` doesn't.

## Test it

```sh
node tools/test.mjs                            # the answers of the engine against the labels in the input
uv run tools/browser_test.py                   # the page in Chrome
```

## How the points get to the graphics card

1. Blood writes the positions into its memory once: Web Mercator as `f32`, and what the rounding lost.
2. The worker copies them out of WebAssembly memory (16 MB, 1 to 1.5 ms on an Apple M4 Max) and transfers the buffer to the page, which copies nothing.
3. `bufferData` puts it on the card (0.6 ms). To pan or zoom changes only a few numbers in the shader.

## Limits

- `engine/pages.blood` reads the files of `tools/data.py`, not every Parquet file.
- The engine uses about 550 MB of memory with this data.
- `BaseLayerViewGL2D` is for the 2D map only. A 3D scene needs a `RenderNode`.
- `web/vendor/` is Blood's browser host (MIT) with small patches, for this version of Blood only.
- `panel/frame.blood` is from Blood too (MIT, [LICENSE-BLOOD.txt](LICENSE-BLOOD.txt)). The map data isn't in this repository.

## License

MIT, see [LICENSE](LICENSE). Code from Blood: [LICENSE-BLOOD.txt](LICENSE-BLOOD.txt). The ArcGIS Maps SDK has its own terms.
