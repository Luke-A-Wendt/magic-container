# Sparse matrix

Use a coordinate hash index and a Magic Container of nonzero records. Convert to a compute-oriented format when numerical kernels dominate.

Baseline: Compressed sparse row (CSR) / dense matrix

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Lookup (row,col) | CSR O(log dᵣ) sorted row / dense O(1) | Expected O(1); worst O(z) | Coordinate hash index; z stored entries, dᵣ row length. |
| Random structural insert / erase | CSR up to O(z + R) | Expected amortized O(1) | Hash + pool; row/column adjacency must be maintained too. |
| Matrix–vector product | O(z + R) CSR | O(z + R) | Unordered scatter may need atomics or per-row grouping. |
| Remove whole row | O(z + R) compressed rebuild | O(dᵣ) expected with adjacency | Need per-entry row/column links or positions for constant unlink. |
| Grow logical dimensions | Dense reallocates / CSR may expand row offsets | O(1) dimensions only | Requires sparse dictionaries, not preallocated row arrays; shrinking requires validation/removal. |
| Export sorted CSR | Already compressed | O(z log z + R) | Comparison sort then row counts; radix alternatives have different assumptions. |

## single

```text
STORE: coordinate→handle hash; pool {row,col,value}
SET(r,c,v):
  validate logical bounds
  if coordinate exists: update (or ERASE for zero)
  else insert entry and register coordinate + adjacency
ERASE(r,c):
  unlink row/column adjacency; remove coordinate index
  pool.ERASE(handle)
MATVEC(x):
  zero y[0..R); for each entry: y[row] += value*x[col]

Parallel scatter must resolve multiple writers to y[row].
```

## multi

```text
Build a row schedule / CSR snapshot when structure freezes.
Partition rows; each worker owns its output y interval.
Compute row dot products; merge no shared writes.
Apply structural command batches between iterations.

O(z + R) work, ideal O((z+R)/p) with balanced rows.
Repacking and long-row imbalance are separate costs.
```

## gpu

```text
Freeze a CSR or blocked snapshot of the dynamic entries.
Assign workgroups to rows / row segments.
Reduce partial sums with a stated accumulation policy.
Keep vectors and sparse arrays resident across iterations.

O(z + R) work; no O-class change from Magic storage.
Regrouping and conversion can dominate highly dynamic runs.
```

## hybrid

```text
Split rows between devices using observed nonzero workloads.
Replicate read-only x or exchange needed vector segments.
CPU and GPU compute disjoint rows; join y.
Commit entry mutations and refresh snapshots between epochs.

Bandwidth, conversion and communication can dominate.
```

## Tradeoff

Frequently changing sparse topology; not a substitute for dense matrices or optimized CSR kernels.

Logical trillion-cell size does not mean trillion stored values. Dense matrices generally should not pay ID maps per scalar.
