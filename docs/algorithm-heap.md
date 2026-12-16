# Indexed heap

Use a binary heap of handles into a Magic Container. Maintain handle → heap position for decrease-key and erase.

Baseline: Binary heap / priority_queue

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Top / push | O(1) / amortized O(log n) | O(1) / amortized O(log n) | Sifting is O(log n); an individual capacity growth can add O(n). |
| Pop top | O(log n) | O(log n) | Pool deletion is O(1); restoring heap order is not. |
| Find arbitrary live object | O(n) by value | O(1) by handle | Different API: assumes the caller holds a handle. |
| Erase / change priority by handle | O(n) search + O(log n) sift | O(log n) | A conventional indexed heap already achieves this. |
| Build heap | O(n) | O(n) | Bottom-up heapify; index-map repairs add constant factors. |

## single

```text
STORE: pool; heap[] of handles; heapPosition[id]
CHANGE_PRIORITY(h,p):
  GET(h).priority ← p
  sift up/down from heapPosition[h.id]
ERASE(h):
  require a live handle h
  i ← heapPosition[h.id]; last ← heap.length−1
  if i ≠ last:
    replacement ← heap[last]; heap[i] ← replacement
    heapPosition[replacement.id] ← i
  heap.pop(); heapPosition[h.id] ← INVALID
  if i < heap.length: sift up/down from i
  pool.ERASE(h)

Every heap swap repairs BOTH heapPosition entries.
Heap movement swaps handles, not large payloads.
```

## multi

```text
Parallelize independent priority calculations over the pool.
Commit priorities; rebuild heap by a level schedule or
perform owner-controlled sifts for a small edit batch.

A single pop remains dependent O(log n).
A sharded priority queue is not automatically an exact
single global priority queue without a top-level merger.
```

## gpu

```text
Compute priorities in parallel; then choose a purpose-built
batch heap rebuild or radix-sort-based priority ordering.
Use scans for batch selection/removal and rebuild positions.

Sorting is not free: comparison sort O(n log n) work.
GPU acceleration favors large batches over one exact pop.
```

## hybrid

```text
CPU owns exact global ordering; GPU computes bulk priorities.
Read back changes in batches, update heap, publish once.
Alternatively partition heaps with an explicit global selector.
The ordering bottleneck limits useful hybrid speedup.
```

## Tradeoff

Large movable payloads plus handle-addressable priority changes.

The indexed-heap improvement comes from heapPosition, not from packing alone.
