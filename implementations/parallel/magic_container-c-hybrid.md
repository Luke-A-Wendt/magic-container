# C / Magic Container / hybrid

STATUS: integration recipe, not a compiled language port.

## Representation
Numeric arrays; explicit ownership and error returns.

## Implementation details
Use a persistent thread pool or C11 threads. One owner per shard, no simultaneous map writers. A payload pointer is borrowed only until the next structural edit.

Expose a C ABI for device buffers, queued kernels and completion. The CPU struct is not a device-compatible descriptor.

## Execution protocol
```text
CPU + GPU OWNERSHIP
1. Partition into CPU-owned and GPU-owned shards.
2. Publish one common immutable input / field epoch.
3. Run CPU owner tasks and GPU batch pipeline concurrently.
4. Wait for both; publish; route commands by owner handles.
5. Migrate only at boundaries; measure to choose the split.
T ≈ max(Tcpu,Tgpu) + transfer + join.
This is not automatically optimal utilization.
```

## Implemented reference
lab/src/cpu-engine.js, lab/src/gpu-engine.js, lab/src/gpu-kernels.js and lab/src/hybrid-engine.js. These are numeric simulation backends, not generic accelerated ports of arbitrary payloads.

## Validation
This recipe is not native C runtime evidence. See docs/VALIDATION.md.
