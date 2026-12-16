# Quadtree / octree

Use one Magic Container for nodes and another for payloads. Child and parent links are handles; the geometric hierarchy remains explicit.

Baseline: Pointer-based region quadtree / octree

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Allocate / reclaim one node | O(1) allocator model | O(1) pool bookkeeping | Space reclamation becomes dense; map overhead is added. |
| Insert one spatial item | O(h) | O(h) | h is tree depth; clustered coordinates can produce deep paths. |
| Remove item + collapse ancestors | O(h) | O(h) | Node deletion O(1) does not remove ancestor maintenance. |
| Range query | O(v + k) | O(v + k) | v nodes visited, k matches; worst O(M+n), not always O(log n). |
| Build n items | O(nh) | O(nh) | For controlled balanced depth h≈log n, about O(n log n). |
| Barnes–Hut force pass | Typically O(n log n), approximation | Same typical bound | Worst O(n²); theta, distribution and error target matter. |

## single

```text
NODE = {bounds, parentHandle, childHandles[4 or 8], items}
SPLIT(node):
  allocate children through Magic Container
  save child HANDLES in parent; distribute item handles
DELETE(item):
  unlink item from leaf; erase payload
  walk parents; merge/reclaim empty children if policy permits
QUERY(region):
  stack ← root handle
  while stack not empty:
    resolve node; prune non-overlapping bounds
    visit children or exact-test leaf payloads

Never cache raw addresses across pool structural edits.
```

## multi

```text
Freeze the tree for queries; parallelize independent queries.
Use per-worker result buffers; concatenate at the join.
Build/update with owner-assigned subtrees or deferred commands.
Compute aggregates bottom-up in depth levels.

Query work remains Σ visited nodes + matches.
Dependent root-to-leaf traversal is not automatically parallel.
```

## gpu

```text
Consider a linear Morton-key hierarchy for bulk rebuilds.
Compute keys → sort → build parent/child handle ranges.
Reduce node summaries bottom-up; dispatch queries over particles.
Compact node pools only between traversal epochs.

Sort-based build O(n log n) comparison work, or fixed-digit
radix passes under explicit key-width assumptions.
GPU divergence and tree depth constrain effective speedup.
```

## hybrid

```text
Assign subtrees / spatial domains to device owners.
Replicate a small top-level tree; exchange boundary payloads
or aggregate summaries needed by remote queries.
Keep owner-tagged node handles; commit migrations between epochs.

Dense nodes improve management/locality, not pruning semantics.
```

## Tradeoff

Dynamic tree node ownership and dense aggregate updates; reuse reclaimed node IDs without breaking child references.

No universal O(log n) quadtree guarantee. Packing nodes does not balance the tree or turn an approximate N-body algorithm into an exact one.
