# Magic Container v1.3 — interactions, visibility and population

## The same four tools on every canvas

The shared tool dock is above the simulation, not buried in the settings sidebar. Select **Attract**, **Repel**, **Vacuum**, or **Fountain** and hold/drag on the canvas. A quick tap queues one simulation epoch. A paused tap waits for Step/Run. Keys 1–4 select tools. Escape releases the pointer force. Pointer-up, pointer cancellation, loss of capture, hidden tabs and scene transitions clear held interaction state.

**Adjust** expands strength (0.25×–5×), reach and fountain rate. These use model/world coordinates; the galaxy adapts them to zoom for a consistent on-screen brush. There is no global mutex: edits are consumed at the next simulation epoch under each engine's existing ownership model.

Attract pulls; Repel pushes. Vacuum pulls with an absorbing inner circle and swept crossing tests. While it is held, emission/refill and upward Auto tuning are suspended; after release the ordinary population rules resume. Fountain emits at the cursor with an outward kick and a repelling field. At a filled Auto target it recycles a bounded share of existing particles and inserts replacements. It does not bypass the single maximum or inflate the Auto target. The rate is per simulated second, and available slots/current target still bound births. Very brief taps make one packet, not a continuous emitter.

Waterfall surface tools, sand pouring/stirring, galaxy blob stamps/black holes and classic pointer erasing remain available beside the shared dock. The original single-thread reference page remains archival; the main player is the updated five-scene experience.

## Galaxy boundaries

Live states are wrapped into a rectangle centered at (800,450) with width 1600/zoom and height 900/zoom. Modulo wrapping preserves overshoot, including motion across more than one world width. Velocity is retained. Rendering also wraps to the viewport, including redraws after zooming. Core and black-hole markers wrap and trails break at seams instead of drawing long lines across the canvas. Distance culling is disabled in wrapped mode; horizon absorption and erasing still remove stars.

Forces use a nearest-image displacement for the two cores, black holes and cursor. The two core orbits retain the restricted model's prescribed/mutual two-body evolution. This is a **camera-sized periodic interaction playground**, not an isolated two-galaxy model or an infinite-lattice gravitational solution. Zoom changes the effective periodic domain, and energy/momentum conservation of a physical closed galaxy is not claimed. Tracers still do not attract each other.

By default the renderer submits every live particle. An explicit drawing budget can still sample the population for compute experiments; the separate submitted-point readout discloses it. Multiple grains/stars can occupy one pixel; no claim is made that each particle is individually resolvable.

## Waterfall and Chladni

The default waterfall has four emitting segments. Existing saved/user-drawn surfaces are retained rather than silently replaced. Pick the Cascade preset to load the new four-head scene.

Automatic sand pouring starts at the plate center. Clicking elsewhere moves the pour position; Center pour restores the center and enables automatic pouring. Initial sand is seeded in a centered brush; Scatter remains a distributed reset. Only square and disk are selectable. The square uses simply-supported Kirchhoff–Love modes, and the disk retains clamped, simply-supported and free-rim Bessel modes. The rectangular analytical reference is retained for reproducibility but removed from the UI at the user's request; this is not evidence that the previous simply-supported rectangular equation was invalid. Grains still follow approximate nodal-seeking transport, not a resolved granular-contact model.

## Population and adaptive timing

There is one maximum beside the live count; its memory reservation is applied with Set limit. Scene switches keep it. Auto starts conservatively near 50K (or less when the ceiling is smaller), then uses measured completed-frame latency. 50K is not a hard clamp. A plateau can be a frame-budget constraint, fill-rate constraint, visibility pause, or manual pause. Status reports the Auto target, its decision and measured p90 work against the selected budget.

Auto's increase threshold now allows exploration up to 86% of the work budget, with small 4% probes near that boundary and larger probes under clear headroom. Reductions remain faster than growth. Exact FPS or a globally optimal count is not guaranteed. Selecting more CPU workers or hybrid is not assumed to be faster; the measured backend selector is retained.

“Fill maximum once” deliberately disables Auto and rebuilds at the applied ceiling. It preserves the scene, not individual particles/handles. Above 200K it asks for confirmation. It is a stress test, not an FPS-controlled fill. Allocation checks, one epoch in flight and the slow-step pause guard still apply. Two-million-point swarm and disk tests succeeded in this environment but were far below real-time; see the measured record.

At target **15 FPS**, the physics timestep is capped at **1/30 second**, not 1/15, to avoid a large destabilizing step. At base scene speed, 15 completed steps/s therefore advances approximately 0.5 simulated seconds per wall second. 30 FPS uses 1/30; 60 uses 1/60. Optional experiment speed multiplies model time as before. The displayed model-speed measurement exposes this distinction.

## Execution and limits

CPU uses worker-owned Magic Containers (or the selectable holes baseline); WebGL2 resident scenes use recyclable slots; WebGPU uses a packed compaction design. Classic swarm/collision GPU adapters still use CPU-owned Magic Container snapshots and transfers, not GPU-resident arbitrary mutations. They now reuse grid, staging, output and texture storage to reduce repeated allocation, and handle tool births/deaths in the owning pool.

Current application ceilings, memory checks and adapter limits remain. 2M is the desktop default reservation, not a throughput promise. WebGL2 supports requests up to its 20M application bound; CPU/classic paths up to 10M. Mobile defaults are reduced. Browser APIs cannot guarantee that a driver will never fail or the device will not heat up.

This release was exercised with actual CPU workers and WebGL2 shaders in Chromium/SwiftShader. Current WGSL changes are supplied but were not compiled or executed here. Firefox, physical GPUs, physical mobile devices, direct file navigation and long-run thermal behavior were not tested.
