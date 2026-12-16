# BVH / bounding tree

A Magic Container owns movable objects or nodes; an independent bounding-volume hierarchy accelerates broad-phase queries.

Baseline: Pointer or array-based BVH

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Add/remove payload | Representation-dependent | O(1) pool bookkeeping | BVH insertion/refit/rebuild is extra. |
| Refit all nodes | O(M) | O(M) | M nodes; parent bounds depend on children. |
| Single update path | O(h) | O(h) | Refit ancestors; tree quality may need rotations/rebuild. |
| Overlap / ray query | O(v + k) | O(v + k) | Visited nodes plus reported candidates; worst O(M+n). |
| Comparison-sort rebuild | O(n log n) | O(n log n) | Pooling does not remove sort/build work. |

## single

```text
Payload handles live in leaf nodes.
Internal node handles reference children, never dense addresses.
UPDATE(object):
  change payload; mark its leaf dirty
  recompute bounds on the path to the root
ERASE(object):
  repair hierarchy first; reclaim leaf/internal nodes
  erase object from Magic Container

Keep topology publication synchronized with payload maps.
```

## multi

```text
Freeze topology; parallelize independent queries.
Refit leaves concurrently, then level-schedule parents.
Rebuild dirty regions under non-overlapping owner tasks.

O(M) refit work; tree height bounds reduction depth.
Load balancing depends on query/shape distribution.
```

## gpu

```text
Sort object keys; construct a linear bounding hierarchy.
Refit bounds bottom-up with safe dependency scheduling.
Dispatch many independent traversals over immutable nodes.
Compact nodes and repair maps only outside traversals.

Packing improves allocation/scan locality, not ray-query order.
Use a dedicated GPU BVH algorithm, not mutex-protected inserts.
```

## hybrid

```text
Partition query batches or spatial domains.
Replicate immutable top-level bounds; preserve owner handles.
Join results with a specified hit/nearest ordering policy.
Transfers and duplicated hierarchy storage are explicit costs.
```

## Tradeoff

Frequent object lifetime changes with handle-based leaves, especially when dense payload passes coexist with geometric queries.

An existing flat BVH already uses compact arrays. Two extra maps may not help a static hierarchy.
