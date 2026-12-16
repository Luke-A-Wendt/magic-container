# Linked list

Store node records in a Magic Container. Prev/next links are handles, not pointers into moving storage.

Baseline: C++ std::list<T>

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Insert at known node | O(1) | O(1) | Allocate a pool row and repair neighboring handle links. |
| Erase known node | O(1) | O(1) | Unlink, then swap-remove; no asymptotic speedup over std::list. |
| kth node / find value | O(n) | O(n) | Logical traversal still follows links, not physical density. |
| Traverse all nodes | O(n) | O(n) | Dense unordered traversal is possible, but is not list order. |
| Single-node splice within owner | O(1) | O(1) | Cross-pool migration of k nodes can require O(k) and handle remapping. |

## single

```text
NODE = {value, prevHandle, nextHandle}
INSERT_AFTER(a, value):
  b ← GET(a).next
  h ← pool.INSERT({value, a, b})
  GET(a).next ← h; if b exists: GET(b).prev ← h
ERASE_NODE(h):
  a,b ← GET(h).prev, GET(h).next
  reconnect a and b
  pool.ERASE(h) // links elsewhere still name stable handles

Never store raw node pointers into the moving payload array.
Head/tail are handles and require endpoint handling.
```

## multi

```text
For independent node properties, process the dense pool
in disjoint ranges; list order is irrelevant to this pass.
Queue link changes; owner commits after the join.
Conflicting adjacent-node edits require ordering/deduplication.

O(n/p) ideal property update; O(b) serial link commit.
Logical list traversal remains dependency chained.
```

## gpu

```text
Compute node properties by dense index in parallel.
For list-order results, first build a rank/order index
using a separate list-ranking / flattening algorithm.
Queue link edits; compact and repair only at phase boundaries.

Dense map O(n) work. This does not turn pointer-dependent
traversal into n independent operations for free.
```

## hybrid

```text
Partition property updates, not competing link mutations.
CPU owns logical list topology and batched edit order.
GPU computes on resident flattened fields.
Join → publish link and value epoch together.
Avoid fine-grained CPU/GPU round trips per node.
```

## Tradeoff

Predictable pooled ownership and optional dense property passes; logical list order stays separate.

std::list preserves addresses of other nodes; this design does not. It preserves handles instead. Cross-container splice is not automatically constant-time.
