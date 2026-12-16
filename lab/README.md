# Magic Container laboratory — source module

This directory retains the source and model notes of the supplied particle laboratory. Run the combined site from the repository root. See ../README.md and ../docs/VALIDATION.md for current setup and evidence.

The text below is inherited engineering documentation, not a new validation claim.

# CASCADE / Boundary-aware plates — v0.5

An editable, local-first particle lab: waterfall, pouring sand on shaped supports, and painted galaxy encounters. Includes packed-pool lifecycle, compatibility GPU simulation, multiple CPU workers, experimental CPU/GPU shards, a 30/60 FPS population pilot, and measured container/spatial-index comparisons.

## Open the lab

Open **cascade-plate-modes.html** in a browser. It contains all scripts, styles, worker code, source downloads and model notes. Leave **Adaptive** selected; the badge above the canvas names the backend actually running. No account, remote simulation server, build installation, external runtime scripts, or Firefox preference changes are required for the WebGL2/CPU paths, subject to the browser's existing graphics and worker permissions. A local server cannot enable a browser-disabled WebGPU API.

This release was tested with software WebGL2 and JavaScript workers in Chromium. Firefox and WebGPU execution were not available in the test environment. The browser's managed policy also prevented direct file/localhost navigation during tests; its exact bundled HTML and Blob workers were executed in a content harness. See **docs/VALIDATION.md**, not historical large-count results, for this release's evidence.

## Sand: validated geometry + edge support

Select **Chladni plate**. Choose **Square**, **Disk**, or **Wide rectangle**. Square and 5:3 rectangle use all-edge simply-supported Kirchhoff–Love bending modes. For the disk choose **simply supported, clamped, or free rim**. Changing either geometry or support changes the eigenmode and displayed dimensionless frequency. These are thin-plate modes, not drum-membrane modes. Disk Poisson ratio is fixed at 0.30; no central clamp is modeled.

Square mode orders are 1..12. Its mixing slider combines only the equal-frequency exchanged pair; equal indices remain a valid single mode. Disk n=0..8 selects nodal diameters and m=1..6 selects the positive radial eigenvalue branch. Rotation changes orientation, not frequency. Unsupported hexagon/ring shapes were removed; imported legacy shapes migrate to the square with a notice.

**Grains may fall off** is independent of mechanical support. Turning it off retains grains within the actual selected boundary. Click/hold with **Pour sand**, set the rate and brush radius, or enable **Automatically pour** up to the active limit. Stir and erase remain available. Fallen grains are deleted and their slots recycled, not animated in 3D. Nodal-seeking sand dynamics are still approximate; the structural mode field is now boundary-specific. Read **docs/PLATE_MODES.md** for equations, assumptions, measured errors, and reproducible tests.

## Galaxies

Select **Galaxy encounter**. **Paint stars** is continuous. **Blob stamp** requests the configured **Blob stars / click** inside the chosen circular radius; the active limit and available capacity cap the count. Paint assigns an initial orbital velocity about the nearer core. The gold/blue ID tag is a persistent visualization tag; for manually painted stars it is not a physical birth-disk classification.

**Erase grains / stars** deletes particles. **Black hole** places a fixed, softened attractor with an absorbing radius. Mass and horizon radius are independent model controls; this is not general relativity. Move/remove tools edit these objects; undo restores object changes, not previously deleted particles. **Cull distance** is measured from the two moving cores' center of mass; 0 disables distance culling. Stars outside the camera remain simulated until a culling/deletion rule applies.

The zoom slider is exponential, approximately **0.005×–31.6×**. Brushes use world coordinates, so a fixed world-radius brush changes apparent size with zoom. Black holes affect stars, not the core-core orbit. Stars do not attract one another. Clear particles empties the pool and disables automatic repopulation; restart/scatter rebuilds it.

## Auto FPS and limits

Choose **30 FPS** or **60 FPS**, then enable **Auto**. It measures completed work and changes the actual target population inside your configured minimum, maximum, live limit and reserved capacity. It keeps rendering quality and physics substeps unchanged. A tolerance band and gradual growth avoid aggressive oscillation; it is a target, not an exact guarantee or a proof of a global maximum.

Water tops up at emitters. Sand fills at the chosen pour rate; the pilot does not keep raising the target while it is still filling. Galaxy top-up is optional. Turning it off allows real losses and manually controlled births, so a higher Auto target alone will not create more stars.

**Population ceiling → Set limit** is now the sole interactive live-particle maximum and reserved-slot capacity. It defaults to 2,000,000 on desktop (100,000 on touch devices), and applies through an explicit rebuild that preserves scene geometry but restarts particles. Auto uses the same value as its upper bound. The Display tab has an independent visual-only drawing sample. **Find my ceiling** is a separate measured stress ladder, not an additional live simulation cap.

## CPU workers and hybrid

CPU mode offers **Magic / packed** and **Reusable holes** on the same worker engine. Select a worker count or **Auto** and click **Apply compute**. Auto uses the browser-reported logical concurrency, capped at 32 and at one worker per 256 reserved slots. This is not core affinity or guaranteed exclusive CPU ownership. Each worker owns a disjoint pool. No SharedArrayBuffer, mutex, cross-origin isolation header, or special browser setting is required.

**Hybrid** runs a GPU-owned population and CPU-worker populations concurrently, then publishes after both complete. Select the CPU share and worker count. This is an experimental, fixed-share partition, not an automatic optimal load balancer. Shared memory bandwidth, graphics submission and transfer overhead can make hybrid slower than GPU-only. This implementation cannot promise maximum utilization or a speedup.

Water's global cell-pressure approximation is limited to one CPU worker or WebGPU. Multiworker CPU, WebGL2 and hybrid use ballistic water rather than silently computing incorrect independent pressure fields. Sand and restricted galaxy forces can be partitioned because their particles share prescribed fields, not pairwise forces.

## Fair comparisons

The **What makes it faster?** panel starts empty. Run locally:

* **Storage A/B:** one worker, same population, rules, numeric payloads and generation metadata; packed live-prefix iteration versus a reusable-hole arena that scans capacity. Three paired trials, 8 warm-up and 24 measured steps each. No rendering in the timed region.
* **Spatial A/B:** direct search, a uniform grid and a quadtree over the SAME packed pool. Rebuild plus 128 exact-radius queries. Every result set is checked against direct search. No performance is attributed to the container when it comes from the index.

Results can favor either representation. The hole baseline is not a bitset-optimized arena, and this is JavaScript, not C++ or a GPU container-only benchmark. Grid/tree tests are separate exact-query experiments, not a new self-gravitating galaxy solver. See docs/LIMITS.md.

## Safety and privacy

The app derives per-backend buffer budgets from the selected ceiling, shows its estimated cost, and prompts before allocations above a desktop/mobile warning threshold. Adapter and engine limits still apply. Mobile/coarse-pointer defaults are reduced. Work is submitted one epoch at a time, hidden tabs suspend simulation, workers/fences have timeouts, and a very slow completed step pauses the interactive run. These are guards, not a guarantee against driver failure, battery drain, thermal throttling, memory exhaustion, or a browser crash. There is no reliable free-VRAM or thermal reading in this lab. Start small; raise capacity deliberately.

No data is uploaded. Save stores scene JSON in browser-local storage; Export creates a local file. JSON v3 stores shapes/settings, not a full particle checkpoint, and accepts older v1/v2 scenes. Nothing has been published.

## Develop or publish later

Edit `src/`, `index.html`, and `styles.css`; rebuild with Python's standard library:

```sh
python3 build.py
```

The modular development page can optionally run at a loopback-only address:

```sh
python3 serve.py
```

Windows: `py -3 serve.py` or `start.bat`. The terminal shows the address; stop with Ctrl+C. For later GitHub Pages, publish the modular project, or rename the standalone HTML to `index.html`. No deployment is included.

## Tests

Node-only tests: `npm test` (no dependencies). Optional browser tests require Python Playwright and a browser; set `CASCADE_CHROMIUM` to its executable:

```sh
python3 tests/plate-webgl.test.py
python3 tests/plate-browser.test.py
python3 tests/webgl.test.py
python3 tests/limits-gpu.test.py
python3 tests/limits-browser.test.py
python3 tests/limits-million.test.py
python3 tests/repair-browser.test.py
python3 tests/experiment-gpu.test.py
```

By default the last test uses inline content; WebGPU can be skipped because the origin is not secure. Set `CASCADE_SERVED_TESTS=1` to use its loopback server on a machine whose browser policy allows it. A skip is not a pass. Alternatively serve `tests/gpu-runner.html` or `tests/experiments-runner.html` on a capable browser. Source and tests are MIT-licensed; see LICENSE.

To regenerate the checked disk catalog, install NumPy/SciPy in your development environment and run `python3 tools/generate_plate_modes.py`. They are not runtime dependencies.
