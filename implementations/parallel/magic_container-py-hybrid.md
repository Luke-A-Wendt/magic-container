# Python / Magic Container / hybrid

STATUS: integration recipe, not a compiled language port.

## Representation
Generic objects; list payloads contain references.

## Implementation details
The process-pool example obtains CPU parallelism without assuming a GIL-free interpreter. Serialize coarse work, not one object per task. Optional free-threaded builds and native numeric kernels need separate validation.

Flatten numeric buffers through a GPU provider. Python objects and lists are host metadata, not shader payloads.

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
This recipe is not native Python runtime evidence. See docs/VALIDATION.md.
