# Python / Magic Container / multi

STATUS: integration recipe, not a compiled language port.

## Representation
Generic objects; list payloads contain references.

## Implementation details
The process-pool example obtains CPU parallelism without assuming a GIL-free interpreter. Serialize coarse work, not one object per task. Optional free-threaded builds and native numeric kernels need separate validation.

## Execution protocol
```text
OWNER SHARDS + EPOCHS
1. Allocate p private Magic Containers; reserve capacities.
2. Route handles as (owner, slot, generation).
3. Freeze shared fields; dispatch independent shard work.
4. Apply owner-only edits; reject stale generations.
5. Join every worker before publishing the epoch.
O(n+b) work; ideal O((n+b)/p) compute + routing/join.
One shared pool instead has O(b) serial owner commit.
```

## Implemented reference
lab/src/cpu-engine.js, lab/src/gpu-engine.js, lab/src/gpu-kernels.js and lab/src/hybrid-engine.js. These are numeric simulation backends, not generic accelerated ports of arbitrary payloads.

## Validation
This recipe is not native Python runtime evidence. See docs/VALIDATION.md.
