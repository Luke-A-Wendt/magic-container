# Java / Magic Container / multi

STATUS: integration recipe, not a compiled language port.

## Representation
Generic ArrayList references; primitive int maps.

## Implementation details
Use a bounded executor and owner-partitioned pools. Join tasks before publication; ArrayList does not become concurrent because it has inverse maps.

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
This recipe is not native Java runtime evidence. See docs/VALIDATION.md.
