> Retained model/engineering notes. Current merged-build tests and changed player defaults: ../../docs/VALIDATION.md and ../../README.md.

# Adaptive execution and the FPS pilot — v0.5

These are distinct controls:

**Adaptive backend** tries available non-fallback WebGPU, then WebGL2, then CPU. It is capability/failure selection, not a comparative hardware benchmark. A failed backend is detached before fallback; the scene survives, the population restarts. An explicitly selected failing backend stops and exposes recovery controls rather than silently changing the requested mode. See VALIDATION.md for tested and untested branches.

**Auto population** measures completed simulation/rendering steps. Every roughly one second it examines achieved cadence and p90 work cost. It decreases counts faster than it increases them, stays between the Auto minimum and the single applied population ceiling, and reserves headroom. This seeks a stable usable count; it neither guarantees exact 30/60 FPS nor proves a globally maximal count. It does not alter resolution, physics substeps, draw budget or model type. A draw cap can still make rendered count lower than simulated count, and both are displayed.

Sand's Auto target is filled at the pour rate, not instantly; upward tuning waits until at least 90% of its current target is occupied. Auto galaxies can top up around the current cores, or leave repopulation off for manual editing. Water top-up requires sources. Hiding or pausing the page suspends tuning, resets cadence samples and cancels ongoing brush interaction.

**Auto workers** uses reported logical concurrency, bounded at 32 and one worker per 256 reserved slots. It does not benchmark the best worker count or pin physical cores. **Hybrid** uses a manually chosen CPU/GPU share; the population pilot tunes the combined target, not that share. More workers or hybrid can be slower; compare completed work and matching scene/physics/draw settings.

**Find my ceiling** is separate from the real-time pilot: full population, 8 warm-up + 32 measured epochs, median/p95 latency, increasing counts, stop on selected latency/allocation/device limit. Its snapshots are short exploratory tests, not thermal stabilization measurements or a C++ comparison.

Memory allocation estimates and safety prompts are not measurements of free RAM or VRAM. A failed GPU allocation/device can still interrupt the browser. Slow-completion pauses and worker/fence timeouts cannot cancel an already submitted GPU kernel. The default mobile/coarse-pointer profile starts with a lower ceiling (100,000 slots) and point rendering. It can still request a higher ceiling explicitly, at its own risk. No crash-proof guarantee is possible.


## Population ceiling revision

The old independent Auto maximum, active limit, and pool capacity UI values have been collapsed into one `populationCeiling`. Auto uses that value as its upper bound; the engine reserves it on Apply. A changed ceiling is explicitly applied with a pool rebuild, which restarts current particle positions; there is no silent in-place GPU resize. Preflight estimates and adapter limits remain distinct resource constraints. Users may request up to 20 million slots where the selected backend can support them; the CPU and global-neighborhood scene modes cap at 10 million, and actual WebGPU devices frequently support fewer due to per-buffer binding limits. Draw sampling is visual-only. Auto can stall below the ceiling if a scene's emitter or pour rate cannot fill fast enough.
