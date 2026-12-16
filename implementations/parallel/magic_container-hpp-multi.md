# C++ / Magic Container / multi

STATUS: integration recipe, not a compiled language port.

## Representation
Generic C++17 source; noexcept move/destruction requirements.

## Implementation details
The provided C++20 example uses jthreads and one owned MagicContainer per task. Join before reading results. One shared container instead needs frozen maps and owner-only structural commits.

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
This recipe is not native C++ runtime evidence. See docs/VALIDATION.md.
