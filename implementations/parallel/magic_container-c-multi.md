# C / Magic Container / multi

STATUS: integration recipe, not a compiled language port.

## Representation
Numeric arrays; explicit ownership and error returns.

## Implementation details
Use a persistent thread pool or C11 threads. One owner per shard, no simultaneous map writers. A payload pointer is borrowed only until the next structural edit.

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
This recipe is not native C runtime evidence. See docs/VALIDATION.md.
