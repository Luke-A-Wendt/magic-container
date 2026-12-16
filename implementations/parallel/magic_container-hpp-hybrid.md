# C++ / Magic Container / hybrid

STATUS: integration recipe, not a compiled language port.

## Representation
Generic C++17 source; noexcept move/destruction requirements.

## Implementation details
The provided C++20 example uses jthreads and one owned MagicContainer per task. Join before reading results. One shared container instead needs frozen maps and owner-only structural commits.

A native GPU host layer uploads plain numeric columns. Do not copy std::vector or arbitrary T objects to the device.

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
This recipe is not native C++ runtime evidence. See docs/VALIDATION.md.
