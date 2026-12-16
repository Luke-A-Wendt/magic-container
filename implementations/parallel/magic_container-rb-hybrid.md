# Ruby / Magic Container / hybrid

STATUS: integration recipe, not a compiled language port.

## Representation
Arrays of boxed Ruby objects.

## Implementation details
Use isolated processes/owners or a native numeric backend rather than assuming CPU-bound Ruby threads scale.

Marshal numerical buffers through a native API. The reference Ruby port is not a kernel.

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
This recipe is not native Ruby runtime evidence. See docs/VALIDATION.md.
