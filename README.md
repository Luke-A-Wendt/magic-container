# [Magic Container](https://luke-a-wendt.github.io/magic-container/)

## Version 1.5.4 — container features and source review

A technical guide to a dense container with constant-time insertion into reserved storage, unordered removal, lookup by ID, and stable live IDs. Dense traversal visits n live values in O(n). The opening presents these features before the **Magic Container demo**, a small interactive example, pseudocode and language implementations.

This edition revises the explanation against the original video's transcript and the author's C++ source. The working particle demo, compute selection and adaptive population controller are unchanged from version 1.5.3.

The complete site includes 20 serial language implementations, 60 acceleration integration recipes, 12 data-structure composition families, a practical [C++ container guide](docs/CPP_GUIDE.md), and isolated benchmarks. The C++ guide compares ten standard containers, explains which contracts a Magic Container can replace, and describes where it belongs inside a larger structure.

The interface and demo use white on black with neutral gray supporting tones. The particle renderers, editable geometry, force tools, identity toy, charts, source views and controls share this palette. Labels, borders and dash patterns distinguish states without relying on hue.

This is a self-contained static website. Simulation and optional scene saves stay in the visitor's browser. There are no API keys or remote simulation services. For GitHub Pages, follow [the deployment guide](docs/GITHUB_PAGES.md); access control is provided by your host, not by this static code. See [the verification record](docs/VALIDATION.md).

## Explore the showcase

Start with **Auto compute**, **Auto population ON**, and the **30 FPS** target. The neighboring live-count and completed-FPS cards hold the single maximum-population control and the **15 / 30 / 60 FPS** selector. **GPU-first Auto** and **Grow automatically** are enabled by default. Storage begins at up to **2,000,000 on desktop** or **100,000 on coarse-pointer devices**, adjusted downward when device limits require it. These are starting reservations: the demo grows beyond them when completed frames have headroom. The nearby input shows the current reservation; applying a number fixes that ceiling.

Four emitters feed the default layout. Hold or drag **Attract**, **Repel**, **Vacuum**, or **Fountain** to pull, push, remove, or create particles. **Edit layout** reveals sources, surfaces, drains, boulders, paddles, and alternate layouts of this same particle model. **Settings** reveals Physics, Population, Compute, Display, and Performance. Pause, step, refill, undo, and fullscreen remain close to the canvas. Reduced-motion preference starts paused.

The reading order is **features → demo → interactive example → algorithm → implementations → C++ comparison → reference**. The identity visualizer uses the actual JavaScript reference container. Click a live entry to watch a tail swap repair the inverse mapping; insert another value to observe ID reuse.

## What the container guarantees

The serial reference maintains `sparse[ids[d]] == d` across the initialized ID permutation. Live values occupy `[0,n)` and reusable IDs occupy `[n,U)`. Reserved insertion and removal by ID have constant bookkeeping when payload movement and destruction are bounded. Growth has a separate cost. Traversing the dense live prefix is O(n).

Order and addresses may change when a value moves. Raw integer IDs can be reused after deletion. The numerical CPU and WebGPU implementations add generations and an explicit free stack; their inactive-slot contract differs from the minimal Rosetta ports. These distinctions appear in the algorithms, source, and field guide.

The C++ comparison covers `std::vector`, `std::deque`, `std::list`, `std::forward_list`, `std::map`, `std::set`, `std::unordered_map`, `std::unordered_set`, `std::flat_map`, and `std::hive`. A Magic Container can replace a restricted application use when its guarantees fit. It cannot preserve every standard-container contract merely by changing the storage underneath. The provided C++ reference itself uses three vectors.

## Population and compute selection

**Auto compute tries hardware GPUs first.** Eligible WebGPU and WebGL2 paths are compared at increasing rendered populations. CPU workers are tested only if no compatible hardware GPU succeeds. CPU and hybrid remain explicit selections. Each tested candidate reserves the current capacity, one candidate at a time. Trials begin at up to 32K desktop / 8K coarse-pointer particles and grow toward the ceiling. Matched physics, rendering settings, and pixel dimensions are retained. The selector prefers the largest population actually measured within 94% of the selected frame budget; lower p90 latency breaks ties.

A matching confirmed result starts playback near 94% of its measured population, subject to the population bounds. It can start above the previous 250K desktop / 32K coarse-pointer extrapolation guards. Those guards remain for unconfirmed estimates only.

During play, Auto grows the live workload when measured work is below 94% of the frame budget and completed FPS remains close to target. It reduces load when work exceeds the full budget or completed FPS misses the target, with a holding region to limit oscillation. A slow completed step also triggers prompt recovery. At 15 FPS, the base physics timestep remains capped at 1/30 second; population feedback still uses the 15 FPS budget.

**Retest compute** refreshes the comparison after substantial workload changes. The increasing trials are bounded measurements, not proof of a global optimum, sustained thermal performance, or an exact FPS. Manual engine and worker selection remain available. See [the complete measurement method](lab/docs/PERFORMANCE.md).

### One visible reservation, automatic growth

**Grow automatically** expands storage only when the actual live count is at least 98% of the reservation, the requested target has reached it, completed FPS is at least 96% of target, and p90 work remains below 94% of the frame budget. A new reservation grows by up to about 1.6×, bounded by device/API limits, the 20M build limit and an explicit buffer allowance. Particle state restarts at its prior live count during storage growth; the drawn layout remains.

The automatic allowance is 512 MiB on desktop and 128 MiB on coarse-pointer devices when no memory hint is available. When the browser exposes a memory hint, it ranges from 128–1024 MiB on desktop or 64–256 MiB on coarse-pointer devices. This is a policy budget for estimated explicit buffers, **not a reading of free RAM or VRAM**. The current bound and budget are displayed beside the population controls. A failed growth attempt restores the last reservation and stops further automatic allocation attempts until automatic growth is re-enabled. Auto can reduce a reservation to fit a fallback backend.

**Apply** fixes the selected maximum and disables automatic storage growth. Live population can still adapt to FPS within that maximum. Larger manual reservations have an estimated memory cost and may request confirmation. Re-enable **Grow automatically** to let the player expand storage again. There is no separate hidden live-population ceiling.

**Refill** keeps the current adaptive target or manual population. **Fill maximum once** explicitly disables Auto and fills the reservation. The Display drawing limit independently samples rendered points; it defaults to every live particle. Compute-only rendering remains an explicit option. Standalone benchmark sizes do not cap the interactive population.

### Execution modes

CPU workers own separate Magic Containers. WebGPU performs resident batch compaction and ID recycling. **WebGL2 compatibility uses fixed recyclable slots** and transform feedback; it demonstrates the particle workload through a different lifecycle. Hybrid overlaps CPU and GPU shards using a fixed adjustable split and can be slower than either device alone. CPU worker counts are scheduling choices, capped at 32, rather than exclusive physical cores.

The default waterfall has independent ballistic particles and editable obstacle contacts. With `n` live particles, `s` scene objects, and fixed substeps, the dense CPU obstacle pass costs O(n × s); a fixed layout gives O(n) work. Rendering, allocation, compaction, and synchronization have separate costs. Optional cell pressure is limited to one-worker CPU or WebGPU; it is not a complete fluid or particle-pair contact solver.

## Algorithms, sources, and measurements

Serial is the initial algorithm/source view. Twelve families show implementation-independent designs and baseline method costs: the Magic Container, vector, ordered array list, handle-linked list, dictionary, integer sparse set, indexed heap, sparse matrix, graph/ECS, uniform grid, quadtree/octree, and BVH. Parallel work/span and synchronization are stated separately. Packing a tree does not improve its geometric pruning bound.

The full serial ports cover **C, C++, Python, JavaScript, TypeScript, Rust, Go, Java, C#, Kotlin, Swift, Nim, Haskell, Ruby, PHP, Lua, Julia, R, Dart, and OCaml**. Each has an API contract and run command. The side switch provides 60 language-specific integration recipes, plus actual C++20 owner-shard, Python process, browser-worker, GPU-host, and hybrid sources where implemented. Recipes are not presented as compiled native GPU ports.

The ordered-versus-unordered benchmark exposes the cost of preserving order. Storage A/B keeps equations and occupancy matched against a reusable-hole scanner. The direct/grid/quadtree benchmark uses the same Magic Container and checks exact result sets, including index rebuild time. Results begin empty and export locally. Simulation FPS measures the combined cost of container, numerical model, backend, and rendering.

Performance readouts include completed-step latency, worker-task intervals, optional GPU timestamps, explicit buffer estimates, and particle-step throughput. They do not represent OS CPU/GPU utilization, total RAM, or free VRAM. No telemetry is uploaded.

## Source, saves, and local development

Valid waterfall saves preserve their geometry. Older saves from removed demos restore their saved waterfall layout, or the default if none exists. Historical models and records remain source references. The legacy `serial-reference.html` play URL leads to the one current demo.

Edit the root `index.html`, `assets/`, the modules in `lab/src/`, and `lab/index.html` / `lab/styles.css`. Language source metadata is in `metadata/`. Regenerate embedded copies and validate with:

```sh
python3 tools/build.py
npm test
python3 tools/check.py
```

Node and Python are development tools. The delivered static site needs no npm packages, application server, CDN scripts, API keys, or remote fonts. The root `index.html` is ready for branch/root GitHub Pages publication. [docs/VALIDATION.md](docs/VALIDATION.md) records executed checks and their limits; historical measurements do not establish current browser or device performance.

For a local checkout outside the managed Sites environment, run `python3 serve.py` (Windows: `py -3 serve.py` or `start.bat`) and open `http://127.0.0.1:8000/`. The server binds only to loopback; stop with Ctrl+C or choose `--port 8001`. Managed Sites environments use their supported preview workflow. Retained browser test scripts from older multi-demo editions are historical tools, not runtime requirements.

## GitHub Pages and exports

Extract the complete ZIP into a repository named `magic-container`; `index.html` is at the ZIP root. Commit and push, then choose **Settings → Pages → Deploy from a branch → main → /(root)**. Keep `.nojekyll`. The deployment guide includes the Git commands. All local asset and source links are relative, so a project URL such as `/magic-container/` works.

Create a fresh deployment ZIP with:

```sh
python3 tools/export-pages.py --output ../magic-container-github-pages.zip
```

The export includes editable sources and generated runtime files, checks the archive and local links, and omits Git history, hosting identity, captured screenshots and old execution logs.

`lab/player.html` embeds the player and its workers. To create a single HTML containing the entire field guide, source collection, and player:

```sh
python3 tools/build.py
python3 tools/standalone.py --output ../magic-container-complete.html
```

Browser support still determines available CPU/GPU paths. A secure origin enables access to supported features; it does not create a WebGPU adapter.

## Credit and license

Based on the mechanism presented in Pezzza's Work, [The magic container](https://www.youtube.com/watch?v=L4xOCvELWlU). The author's [StableIndexVector](https://github.com/johnBuffer/StableIndexVector) includes dynamic growth and validity-aware handles. The 20 serial ports here are independent, fixed-capacity examples with reusable integer IDs; they are not full ports of that library. The original media is linked, not redistributed. Source lineage is in [docs/PROVENANCE.md](docs/PROVENANCE.md); technical references are in [docs/SOURCES.md](docs/SOURCES.md). Original project code and explanatory material are MIT-licensed; external works retain their own rights.
