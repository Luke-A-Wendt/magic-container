> Retained model/engineering notes. Current merged-build tests and changed player defaults: ../../docs/VALIDATION.md and ../../README.md.

# Compute limits and fair interpretation

## What the new implementation actually offers

* Real creation/deletion across CPU, compatibility GPU and implemented WebGPU paths.
* Worker-owned packed pools, not a shared concurrently-mutated container.
* A fixed-share CPU/GPU hybrid with independent populations and prescribed common fields.
* Auto changes point targets within already allocated memory; raising capacity is explicit and resets particles.
* A CPU packed-versus-holes baseline and exact query indexes over a packed pool.

## What it does not establish

A one-million-slot lifecycle test ran on software WebGL2, with full payload/flag audit. No physical-GPU, Firefox, sustained-thermal or interactive million-point FPS result was measured for this release. The current WebGPU shaders were not compiled/executed in the available environment. Earlier releases' million-particle records do not validate these new editor branches. There is no claimed 10×/100×/1000× speedup or crash immunity.

No single abstraction guarantees all cores and a GPU are optimally utilized. CPU/GPU transfer, scheduling, graphics contexts, shared memory bandwidth and unequal workload shares matter. The hybrid waits for its slower branch; changing its share requires Apply compute and restarts the pool. The best configuration is workload/device-dependent. CPU Auto means the permitted reported worker count, not a measured optimum.

## Isolating the magic container

The storage test compares the packed pool with an ID-indexed hole arena. Both retain generations and a free-ID stack. It measures numeric physics, live scanning, deletion and refill in a worker, excluding rendering. Exact trajectories can diverge after birth-ID reuse and unordered deletion; populations, initial seeds, mathematical rules and bounds are matched. It is not a proof that packed wins all workloads.

At sparse occupancy, scanning only the live prefix can save many hole checks. At high occupancy, arithmetic dominates and that gain can be small; moving payloads and repairing maps cost work. The baseline is deliberately straightforward, not a sophisticated bitset/segmented arena. The live CPU selector also allows either representation with the same worker count and scene, so the full rendering path can be compared manually.

The spatial test holds the packed representation fixed and changes only the index: direct radius scan, uniform grid or quadtree. Synthetic clustered points stay within the benchmark's bounded 1600×900 domain. Rebuild plus 128 exact-radius queries are timed. Results are checked against the direct scan outside the timed section. Indexes are epoch snapshots, not stale-ID-safe dynamic structures.

A speedup in the second test comes from pruning spatial search, not from the packed pool alone. A GPU versus JavaScript comparison measures different execution hardware/runtime and rendering paths, not a container-only benefit. There is no C++ implementation or benchmark newly added in this release.

## Inspect the evidence

The interface starts with no benchmark numbers. Measurements run on the visitor's device and export methodology/settings along with results. A ratio below one means the measured variant lost to its baseline. Keep scene, model, occupancy, churn, substeps, draw cap and backend fixed when making a storage claim. Make one change at a time.

Use a moderate allocation budget and a 30 FPS target first on a mobile device. Try 60 only after establishing comfortable performance. The app estimates allocations and checks limits; it cannot read reliable remaining VRAM, enforce a temperature ceiling, stop OS scheduling interference or guarantee against an out-of-memory/driver/browser failure.
