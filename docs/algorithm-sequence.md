# Python-style list

An ordered positional sequence can store an order array of Magic handles, but middle edits still shift that order array.

Baseline: Python list / dynamic array

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Index / set element | O(1) | O(1) | One order lookup + handle resolution adds indirection. |
| Append | Amortized O(1) | Amortized O(1) | Append a handle and an element; reserve policies still apply. |
| Insert / delete position i | O(n−i) | O(n−i) | You shift handles instead of large payloads, not fewer logical positions. |
| Delete by stable handle | No inherent handle API | O(n) ordered / O(1) unordered | Finding/removing its order slot is not made free. |
| Traverse in order / find value | O(n) / O(n) | O(n) / O(n) | Dense pool order can differ from sequence order. |

## single

```text
STORE: Magic Container pool; order[] of live handles
APPEND(value):
  h ← pool.INSERT(value); order.push(h)
AT(i): return pool.GET(order[i])
INSERT(i,value):
  h ← pool.INSERT(value)
  shift order[i..n) right; order[i] ← h
ERASE(i):
  h ← order[i]; shift order[i+1..n) left
  order.pop(); pool.ERASE(h)

O(n) middle edits remain. Large payloads move less.
If rank updates dominate, use an order-statistics tree
(O(log n) rank/edit), accepting O(log n) indexing.
```

## multi

```text
Freeze order[] and pool maps.
PARALLEL resolve disjoint order ranges and compute outputs.
Queue edits in order; commit through a single owner.
Ordered deletion batch: stable scan of surviving handles.

Map O(n) work, ideal O(n/p); structural edits are separate.
Python runtime parallelism is not implied by this algorithm.
```

## gpu

```text
Upload flattened numeric values and order-to-dense mapping.
Gather by order index, compute, write unique outputs.
Batch edit handles with stable scan/scatter.
Rebuild positional ranks before the next epoch.

O(n) work + scan; gather adds indirection.
Boxed Python objects cannot be copied into a shader as-is.
```

## hybrid

```text
Split read-only sequence ranges; flatten numeric work for GPU.
CPU retains object ownership and ordered edit log.
Join results, then commit edits in sequence order.
Transfers and ordered commits can dominate.

No change to O(n) ordered middle erase.
```

## Tradeoff

Useful when large payloads need identity and most edits move small handles rather than payloads.

Not a drop-in performance upgrade for Python list. Do not drop order, negative-index behavior, slices, or ownership semantics merely to claim O(1).
