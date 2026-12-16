# CASCADE v0.5 architecture

This release separates storage representation, physics, spatial queries, execution backend and rendering. They do not receive interchangeable performance credit.

## CPU packed pool

Each worker owns `state` (four Float32 values per capacity slot), `ids`, `sparse`, `generation`, `free`, and a grid when needed. Live payloads occupy `[0,n)`. `sparse[ids[d]] == d` for each live position. Delete swaps the final live payload into the hole, fixes its inverse map, invalidates the deleted ID, advances its generation and pushes the ID onto the free stack. Generation exhaustion retires a slot rather than wrapping. Logical handles are valid only in one pool lifetime; with several workers, a handle also needs a shard identifier. There is no stable raw address guarantee.

The numeric pool arrays cost 32 bytes per reserved slot. CPU display estimates add 60 bytes per maximum drawn particle as a conservative allowance for transfer/merge/tag/render staging, plus worker grids and fixed overhead. It is not measured process memory and does not account for all graphics-driver copies. Each worker's result buffer is transferred, not JSON-serialized. The host merges draw samples and waits for rendering completion. This cost is part of completed-step latency.

`SlotPool` keeps each payload at its ID-indexed position, reuses vacant slots, and scans the reserved array while skipping inactive entries. It has the same generation/free-list metadata and physics methods as `CPUPool`. The implementation intentionally provides a simple, understandable baseline, not the fastest possible sparse arena. At high occupancy there may be little packed-iteration benefit, and payload movement can cost more than checking a hole.

## Multiple workers

`CPUEngine` divides capacity into deterministic shards. The selected worker count is bounded by browser-reported concurrency, 32 workers, and a minimum 256 reserved slots per worker. Each receives the same analytic fields and object list with different seeds, and a proportional share of births, live target and draw budget. Integer partitions preserve total requested counts. The main thread launches all worker requests and awaits all replies. No lock or shared memory is used. Workers may execute on logical CPUs at the browser/OS scheduler's discretion; the setting is not processor affinity.

There is no cross-shard particle interaction. A global grid-pressure field would need reduction/exchange before integration, so multiworker water is explicitly ballistic. The field-independent sand and restricted star models are appropriate for this partition.

## WebGPU packed pool

Payloads and dense IDs are double buffered. A combined slot array stores inverse positions, generations and the free-ID stack. Core reserved storage is `52 × capacity` bytes, plus occupancy grid, uniform/indirect/statistics buffers. Uniform parameters are now **448 bytes**, including shape, paint, eraser, experiment, core-path and plate-mode fields. The compact pass also reads a 1,025-texel RGBA32F radial lookup texture for disk modes.

An epoch executes reset, optional grid construction, compact, prepareSpawn, spawn, publish, render. Compact performs local 256-lane scans and group-level atomic range reservations. Surviving destinations are unique; deleted IDs return to the free stack. Spawn runs after compaction and allocates distinct free IDs, capped by free storage and the live limit. The host reads small statistics, not all payloads. Shader compilation is checked before startup is accepted. Errors from retired engines cannot shut down a replacement. This branch is implemented but its revised shaders were not executed in the current test environment; see VALIDATION.md.

## WebGL2 compatibility GPU

This is GPU physics using transform feedback, not CPU physics with GPU rendering. It uses two interleaved 24-byte slot states: position, velocity, birth epoch and flags. It is **not a packed sparse set** and does not expose external generational handles.

The update pass marks deaths. When births are requested, a GPU reduction hierarchy computes live counts and local bit masks. It is copied device-side to an RGBA32UI texture, and a subsequent transform-feedback pass computes each dead slot's free rank. Exactly the first requested free ranks spawn; no stochastic approximation or full-state CPU readback is needed. Work scales with the current working prefix, which Auto can shrink, not just with visible/live grains. Floating-point render-target extensions are unnecessary. Extra storage includes row-padded reduction buffers and the rank texture; the UI estimate includes both.

## Shared structural eigenmodes

All execution paths use the boundary-specific model in PLATE_MODES.md. CPU workers cache the same Float32 radial lookup that WebGL2 and WebGPU upload to a small texture. Square/rectangular fields use exact sine-product eigenfunctions, evaluated numerically; disk fields use the Bessel catalog and cubic Hermite interpolation. Texture storage is 16,400 bytes plus mode uniforms, independent of particle count. This field is not a spatial neighbor index or a new particle container.

## Hybrid

`HybridEngine` runs a GPU population and a transparent CPU-rendered overlay. CPU and GPU start each epoch concurrently; both must finish before publication. CPU share is explicit (5–50%), not automatically optimized. Aggregate counts and buffer estimates include both branches; the larger simulation time is not the sum of overlapping times. End-to-end time includes both graphics contexts and transfers. GPU and CPU can compete for shared bandwidth, so hybrid may be slower. The hybrid owner cleans up both engines on replacement.

## Editors and epochs

Pointer edits queue small commands consumed exactly once at a simulation boundary. A blob requests an integer number of births in a disk. Held painting accumulates a fractional rate across epochs. Erasure, off-support sand, swept horizon crossings and distant stars are actual lifecycle deaths. Clear requests a zero live limit for one epoch, and disables repopulation. Object undo is not a full simulation undo.

Capacity Apply, backend changes, scene changes, scatter and restart rebuild populations. They do not preserve old handles or particle checkpoints. Live-limit changes, painting and normal Auto adjustments do not reallocate buffers.

## Spatial indexes

The benchmark's uniform grid and quadtree store IDs into the same packed pool; queries resolve those IDs via the inverse map. Positions are a bounded synthetic scene. Indexes are snapshots: rebuild after motion or structural mutation, before another query. They do not contain generations and cannot safely outlive an epoch with recycled IDs. Exact result sets are checked against a brute-force scan. Index rebuild is timed. They are not installed as a disguised approximation to the galaxy physics, which has only two core forces plus at most 64 fixed attractors per star.

## Primary API references

* Browser-reported logical concurrency: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/hardwareConcurrency
* Worker ownership / messaging: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
* Transferable buffers: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
* Transform feedback: https://developer.mozilla.org/en-US/docs/Web/API/WebGLTransformFeedback
* WebGPU: https://www.w3.org/TR/webgpu/
* WGSL: https://www.w3.org/TR/WGSL/
* Sparse-set swap/pop implementation reference: https://github.com/skypjack/entt/blob/main/src/entt/entity/sparse_set.hpp
* Quadtree API/primary implementation: https://github.com/d3/d3-quadtree (the benchmark tree here is a small independent implementation, not a bundled dependency).
