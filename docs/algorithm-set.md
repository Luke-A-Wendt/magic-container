# Sparse integer set

The Magic Container is particularly natural for bounded integer IDs. Use hashing for arbitrary external keys.

Baseline: Bit set / integer sparse set

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Membership / insert / erase | O(1) bit operation | O(1) | Both are constant work with allocated bounded universe. |
| Enumerate live members | O(U/w + n) word scan | O(n) | Assumes bit scanning by machine word of width w. |
| Union / intersection | O(U/w) bitwise words | O(n₁+n₂) union / O(min(n₁,n₂)) filtering | Compare occupancy; dense bitsets can be better. |
| Space excluding values | O(U) bits | O(U) index words | Two maps are much larger than one bit per ID. |

## single

```text
STORE: full inverse ids[] and sparse[]; n live members
INITIALIZE(U): n ← 0; ids[d] ← sparse[d] ← d for all d < U
CONTAINS(id): 0 ≤ id < U AND sparse[id] < n

INSERT_MEMBER(id):                    // caller supplies the ID
  require 0 ≤ id < U
  if CONTAINS(id): return false
  d ← sparse[id]; displaced ← ids[n]
  swap(ids[n], ids[d])
  sparse[id] ← n; sparse[displaced] ← d
  n ← n+1; return true

ERASE_MEMBER(id):
  if not CONTAINS(id): return false
  d ← sparse[id]; last ← n−1; moved ← ids[last]
  swap(ids[d], ids[last])
  sparse[moved] ← d; sparse[id] ← last
  n ← last; return true

INTERSECTION(A,B):
  visit member IDs in the smaller live prefix
  emit id when the other set CONTAINS(id)

Sets share one externally defined integer universe.
The allocator-issued-ID pool has a different INSERT API.
```

## multi

```text
Partition the bounded ID universe for membership updates.
Enumerate each shard’s dense live IDs concurrently.
Intersection: independent membership checks, local output lists.
JOIN output lists or prefix-scan their sizes.

O(min(n₁,n₂)) work; ideal work/p + output concatenation.
```

## gpu

```text
Parallel membership checks over the smaller live stream.
Keep flags → exclusive scan → compact the intersection.
Build output membership map at a later dispatch boundary.

O(min(n₁,n₂)) work + scan; O(log n) ideal scan span.
For dense universes, GPU bitwise AND may use less bandwidth.
```

## hybrid

```text
Partition ID ranges without overlapping mutation ownership.
Compute intersections on resident CPU/GPU shards.
Concatenate output member IDs from the same external universe.
Device/shard tags are routing metadata, not different set keys.
Do not transfer a full dense bitset to save a tiny local scan.
```

## Tradeoff

When n is much smaller than U and enumeration dominates.

Explicit-key sparse set and allocator-issued Magic IDs have different APIs. Do not substitute one for the other without defining insertion behavior.
