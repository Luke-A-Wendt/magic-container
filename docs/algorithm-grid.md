# Uniform spatial grid

A Magic Container owns particles; buckets store handles or epoch-local dense indices. The grid, not the container, culls distant candidates.

Baseline: All-pairs search / existing uniform grid

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Pool add / erase | Representation-dependent | O(1) bookkeeping | Bucket membership update is a separate obligation. |
| Build a fixed grid | O(n + C) | O(n + C) | C allocated cells; touched-cell schemes can avoid full clears. |
| Radius query | O(n) direct scan | O(c + k) candidates | c visited cells, k candidates; output cost cannot disappear. |
| All-particle local interactions | O(n²) all pairs | O(n + C + K) | K candidate tests; worst-case O(n²) in crowded cells. |
| Move between cells | O(1) with bucket backlinks | O(1) with bucket backlinks | Stable IDs avoid repairing all references after a pool swap. |

## single

```text
BUILD:
  clear C bucket heads
  for each live particle:
    cell ← floor(position / cellWidth)
    link stable handle into bucket[cell]
QUERY(position,radius):
  visit cells intersecting the query region
  resolve each candidate handle; exact distance filter

If buckets store dense indices, rebuild or repair after swaps.
If incremental, store each particle’s bucket position.
```

## multi

```text
Freeze positions; build a GLOBAL cell index.
Partition output particles among workers.
Each worker reads all required neighbor cells and writes
ONLY its owned outputs (gather / Jacobi), or use reductions.
JOIN; then commit births/deaths and rebuild next epoch.

O(n+C+K) work. Do not silently ignore cross-shard contacts.
```

## gpu

```text
Histogram cell occupancy → scan offsets → scatter IDs.
DISPATCH BOUNDARY
For each particle, gather neighbors from nearby cell ranges.
Write own next state; avoid pair scatter races.
Compact survivors and publish the next state.

O(n+C+K) work with integer bucketing assumptions.
Comparison-sort cell ordering instead adds O(n log n).
```

## hybrid

```text
Share a complete snapshot/index OR partition spatial domains
and exchange a halo at least as wide as the interaction radius.
CPU/GPU compute owned outputs concurrently; JOIN.
Migrate moving particles between owners only at boundaries.

T includes grid build, halo/snapshot transfer and load skew.
```

## Tradeoff

Near-uniform local interactions with a suitable cell size; complements the Magic Container.

The grid can be used without Magic storage too. An orders-of-magnitude reduction in candidates belongs to the spatial index, not the pool.
