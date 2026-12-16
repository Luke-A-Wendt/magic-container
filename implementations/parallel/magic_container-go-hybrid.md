# Go / Magic Container / hybrid

STATUS: integration recipe, not a compiled language port.

## Representation
Generic slices with explicit value/ok outcomes.

## Implementation details
Use bounded worker goroutines, one owner per pool. Channels carry commands and completion, not conflicting writes to shared slice maps.

A native GPU bridge must define device lifetimes and completion. Runtime-owned pointers stay off the device.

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
This recipe is not native Go runtime evidence. See docs/VALIDATION.md.
