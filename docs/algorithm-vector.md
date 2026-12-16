# Vector / array

Use dense values directly when positions are the API. Add Magic identity only when callers need handles across swaps.

Baseline: C++ std::vector<T>

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Read / write position i | O(1) | O(1) | Dense access is positional; handle lookup is a separate O(1) operation. |
| Append / pop back | Amortized O(1) / O(1) | Amortized O(1) / O(1) | No asymptotic improvement; fixed reserved payload storage gives O(1) append. |
| Ordered middle insert / erase | O(n) | O(n) | Shifts and reverse-map repairs remain linear if order must be preserved. |
| Unordered erase by known index | O(1) swap-and-pop | O(1) | The new benefit is stable logical identity, not faster swap-and-pop. |
| Iterate / search by value | O(n) / O(n) | O(n) / O(n) | Maps increase memory footprint; may be a loss for pure numeric arrays. |
| Reserve larger capacity | O(n) when relocating | O(n + U′) | Copy values; initialize enlarged inverse map. |

## single

```text
UNORDERED_MAGIC_VECTOR:
  payloads live in Magic Container
  at_position(i) → values[i]          // O(1)
  resolve(handle) → values[sparse[id]] // O(1)
  push(v) → INSERT(v)
  unordered_erase(handle) → ERASE(id)

ORDERED_ERASE(i):                     // O(n−i)
  require 0 ≤ i < n
  deletedID ← ids[i]; last ← n−1
  for d in i .. last−1:
    move values[d+1] into values[d]
    ids[d] ← ids[d+1]; sparse[ids[d]] ← d
  destroy/clear values[last]
  n ← last
  ids[n] ← deletedID; sparse[deletedID] ← n

The two erase methods have DIFFERENT contracts.
```

## multi

```text
Freeze length and index maps.
Split values[0..n) into p disjoint output ranges.
PARALLEL apply f(value) with no structural mutation.
JOIN; one owner performs requested insert/erase operations.

Independent map: O(n) work, O(n/p) ideal compute.
Ordered batch erase: mark → scan → scatter, O(n) work.
Single ordered erase still moves a suffix.
```

## gpu

```text
Keep numeric payloads resident in device memory.
PARALLEL MAP each element to a unique next output.
For ordered batch removal:
  keep flags → stable scan → scatter values + IDs
  rebuild affected reverse maps and free IDs
PUBLISH after all passes.

O(n) work; scan span O(log n).
Order-preserving O(1) random deletion is NOT created.
```

## hybrid

```text
Partition disjoint numeric ranges between CPU and GPU.
Update both concurrently; synchronize before publication.
Keep stable device ownership to avoid full-frame copies.
Batch edits at a shared epoch boundary.

T ≈ max(nc/CPU_rate, ng/GPU_rate) + transfers + commit.
Do not add identity maps to an ordinary numerical vector
unless the application needs the identity guarantee.
```

## Tradeoff

Handle-stable dynamic objects, not a default replacement for dense numerical arrays.

Changing order is a semantic change. A “faster std::vector::erase” claim must not compare unordered deletion with ordered deletion without saying so.
