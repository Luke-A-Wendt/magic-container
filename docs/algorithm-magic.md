# Magic Container

A dense sequence of live payloads, plus two inverse ID maps. Identity is separate from location.

Baseline: Array with holes / ordered vector

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Lookup by live ID | O(1) with a slot index | O(1) | Bounds check + inverse lookup; no hashing. |
| Insert with reserved storage | O(1) into a known free slot | O(1) | Payload construction cost is separate. Growing storage makes append amortized O(1). |
| Erase arbitrary live ID | O(1) hole / O(n) ordered shift | O(1) bookkeeping | One tail move; order and addresses may change. |
| Visit all live values | O(U) scanning holes | O(n) | Against a vector, both already scan in O(n). |
| Initialize / grow maps | Representation-dependent | O(U) / O(U′ + n) | New ID entries must be initialized; not constant-latency growth. |
| Find by payload / clear owned values | O(n) / O(n) | O(n) / O(n) | No value index; destructors still execute. |

## single

```text
INITIALIZE(U):                         // O(U)
  n ← 0
  for d in 0 .. U−1: ids[d] ← d; sparse[d] ← d

CONTAINS(id):                          // O(1)
  return 0 ≤ id < U AND sparse[id] < n

INSERT(value):                        // O(1), capacity available
  require n < U
  id ← ids[n]; values[n] ← value; n ← n+1
  return id

ERASE(id):                            // O(1) bookkeeping
  require CONTAINS(id)
  d ← sparse[id]; last ← n−1; moved ← ids[last]
  if d ≠ last: move values[last] into values[d]
  swap(ids[d], ids[last])
  sparse[moved] ← d; sparse[id] ← last
  destroy/clear the old payload tail; n ← last

FOR EACH value IN values[0..n): visit(value) // O(n)
```

## multi

```text
OWN p shards; each shard owns a Magic Container.
HANDLE = (shard, slot, generation)

EPOCH(commands):
  route each command to its owner; reject stale generations
  freeze shared inputs / build any required global field
  PARALLEL for each shard:
    update disjoint live payloads
    apply owner-only deletions; recycle IDs
    insert assigned births up to reserved capacity
  JOIN all workers
  publish the new epoch

Work: O(n + b); balanced compute time: O((n+b)/p)
PLUS shared-field build, routing, imbalance and synchronization.
One global dense pool instead: parallel read/update, then
O(b) serial owner commit. Do NOT concurrent swap-remove.
```

## gpu

```text
GPU EPOCH:                         // separate free-stack variant
  read immutable old values, IDs and generation metadata
  PARALLEL: compute each next value; mark survive[i]
  rank ← EXCLUSIVE_SCAN(survive)    // work-efficient scan
  PARALLEL survivors:
    write nextValues[rank[i]], nextIDs[rank[i]]
    set sparse[id] ← rank[i]
  PARALLEL deaths:
    set sparse[id] ← INVALID; advance generation or retire
    gather reusable IDs into free stack
  DISPATCH BOUNDARY
  reserve bounded output ranges for requested births
  initialize values + IDs + reverse maps
  DISPATCH BOUNDARY; publish new count and buffers

O(n+b) work; ideal scan span O(log n).
Time model: O((n+b)/P + log n) plus launch/bandwidth/contention.
This batch algorithm is NOT O(1) per deletion in isolation.
```

## hybrid

```text
PARTITION into CPU-owned shards and a GPU-owned pool.
HANDLE = (device, shard, slot, generation)
BUILD common immutable inputs required by this epoch.
IN PARALLEL:
  CPU: owner updates + local commits on p workers
  GPU: update → scan/compact → recycle/spawn
WAIT for CPU and GPU completion; publish once.
Migrate ownership only between epochs; repair routing.

T ≈ max(Tcpu(nc,p), Tgpu(ng)) + transfer + join
nc + ng = n. Choose split from measurements, not core counts.
Resident independent fields are cheap to partition. Neighbor
physics needs shared fields/halos, not independent fake worlds.
```

## Tradeoff

Large live scans and frequent unordered deaths, with small stable live IDs. At low occupancy, avoids scanning unused slots.

Two 32-bit maps cost 8U bytes, excluding payloads. Raw IDs are reusable. Generation handles, retirement, exceptions and cross-pool ownership are explicit extensions. Stable IDs are NOT stable pointers.
