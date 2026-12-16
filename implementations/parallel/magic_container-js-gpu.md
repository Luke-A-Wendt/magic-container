# JavaScript / Magic Container / gpu

STATUS: integration recipe, not a compiled language port.

## Representation
Typed index arrays; generic Array references.

## Implementation details
The implemented WebGPU engine uses WGSL and device-owned buffers. WebGL2 is a fixed-slot compatibility path, not the same container.

## Execution protocol
```text
DEVICE-RESIDENT BATCH PIPELINE
1. Flatten payloads; allocate two states, ID maps and free IDs.
2. Update old state; mark survivors without mutating readers.
3. Prefix scan + scatter; repair live ID-to-dense mappings.
4. Invalidate deaths; advance generation or retire exhausted IDs.
5. Recycle/spawn within capacity; publish after dispatch boundaries.
O(n+b) work; ideal O((n+b)/P + log n) plus GPU overhead.
The separate-free-stack variant uses INVALID + generation,
not the full-permutation raw-ID membership test.
```

## Implemented reference
lab/src/cpu-engine.js, lab/src/gpu-engine.js, lab/src/gpu-kernels.js and lab/src/hybrid-engine.js. These are numeric simulation backends, not generic accelerated ports of arbitrary payloads.

## Validation
This recipe is not native JavaScript runtime evidence. See docs/VALIDATION.md.
