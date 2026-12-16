# Magic Container and the C++ standard containers

The Magic Container is an object pool for workloads that repeatedly scan live objects and remove arbitrary members. Its three arrays separate an object's identity from its current location. Erasing one value moves the last live value into the gap and repairs the reverse mapping.

The useful combination is **dense iteration, cheap removal and stable live IDs**. A vector already supplies dense iteration. A list already supplies constant-time removal at a known iterator. A hash table already supplies average constant-time lookup. The Magic Container combines a particular set of these properties by giving up stable order and addresses.

## The operation contract

Let `n` be the live population and `U` the allocated ID capacity. These bounds describe container bookkeeping with bounded-size payload operations; a costly constructor, move, destructor, hash or key comparison remains costly.

| Magic Container operation | Cost | Condition |
|---|---|---|
| Get or test a live ID | O(1) | ID is a compact slot, not an arbitrary key |
| Insert a value | O(1) | Payload and index capacity already reserved |
| Insert with geometric growth | Amortized O(1) | A growable variant; an individual growth can be linear |
| Erase by ID | O(1) bookkeeping | At most one payload relocation and destruction; order may change |
| Scan all values | O(n) | Walk the live prefix |
| Find an arbitrary value | O(n) | No secondary index |
| Initialize the full inverse maps | O(U) | This implementation initializes both permutations |
| Clear owned values | O(n) in general | Destroy live objects and invalidate retained handles as required |

The [C++ reference](../implementations/magic_container.hpp) uses three `std::vector`s and reserves a fixed capacity. It returns a reusable integer ID. Its move-assignment and destruction requirements protect the mapping when a tail value is relocated. It is deliberately smaller than a complete standard-library container: it does not offer the full allocator, copying, iterator or exception contract of those containers.

Two maps cost `2 × U × sizeof(index)` bytes. That is `8U` with 32-bit indices, or `16U` with 64-bit indices. The provided C++ port uses `std::size_t`; payload storage and optional generations are additional. Reserving capacity for a million values does not construct a million payload objects, but it does reserve their storage.

The related [sparse-set representation](https://research.swtch.com/sparse) also uses dense/sparse lookup, but its membership invariant differs. The full inverse-permutation form here validates a live raw ID with a bounds check and `sparse[id] < n`; that shortcut is not correct for every sparse-set implementation.

## Compare the guarantees, then the costs

The table describes single-element operations. For sequences, the insertion/erasure position is already known; discovering it can require a scan. For associative containers, the table distinguishes erasing a key from erasing an iterator. `B` is the number of hive element blocks.

| Container | Access / find | Insert one | Erase one | Visit all |
|---|---|---|---|---|
| `std::vector` | O(1) index; O(n) value search | Amortized O(1) at back; O(n) in middle | O(1) at back; O(n) in middle | O(n), contiguous |
| `std::deque` | O(1) index; O(n) value search | O(1) at ends; O(n) in middle | O(1) at ends; O(n) in middle | O(n), ordered |
| `std::list` | O(n) search or nth element | O(1) at known iterator | O(1) at known iterator | O(n), linked order |
| `std::forward_list` | O(n) search or nth element | O(1) after known predecessor | O(1) after known predecessor | O(n), forward order |
| `std::map`, `std::set` | O(log n) by key | O(log n), without a useful hint | O(log n) by key; amortized O(1) by iterator | O(n), sorted keys |
| `std::unordered_map`, `std::unordered_set` | Average O(1), worst O(n) | Average O(1), worst O(n) | Average O(1), worst O(n) | O(n), unspecified order |
| `std::flat_map` | O(log n) by key | O(n) | O(n) | O(n), sorted keys |
| `std::hive` | O(n) search; no random access | O(1) | O(1), plus up to O(B) when a block empties | O(n), skips erased slots |

Standard basis: [vector overview](https://eel.is/c++draft/vector.overview) and [modifiers](https://eel.is/c++draft/vector.modifiers), [deque](https://eel.is/c++draft/deque.overview), [list](https://eel.is/c++draft/list.modifiers), [forward_list](https://eel.is/c++draft/forward.list.modifiers), [ordered associative containers](https://eel.is/c++draft/associative.reqmts), [unordered associative containers](https://eel.is/c++draft/unord.req), [flat_map](https://eel.is/c++draft/flat.map.overview), and [hive modifiers](https://eel.is/c++draft/hive.modifiers).

### Can it fully replace a standard container?

**Not while preserving that container's complete contract.** It can replace a particular use of a container when the application only needs a bag of live values, opaque handles and iteration.

A `vector` keeps sequence order. A `list` keeps surviving references valid and supports splicing without moving values. Ordered maps and sets support key ordering and range queries. Unordered maps and sets preserve surviving references even through rehash, and an erase must not reorder surviving elements. Swap-removal does not satisfy those contracts. Adding a familiar method name does not make the guarantees equivalent. [Vector](https://eel.is/c++draft/vector.modifiers) · [List operations](https://eel.is/c++draft/list.ops) · [Ordered requirements](https://eel.is/c++draft/associative.reqmts) · [Unordered requirements](https://eel.is/c++draft/unord.req)

`std::hive`, added for C++26, is a particularly relevant comparison. It chooses insertion positions, reuses holes and keeps surviving objects in place during ordinary insertion and erasure. The Magic Container instead compacts values and supplies an ID-to-position map. Choose between stable addresses and a packed live prefix according to the workload. Check library support before relying on hive. [Storage model](https://eel.is/c++draft/hive.overview) · [Exact erase complexity](https://eel.is/c++draft/hive.modifiers) · [WG21 adoption record](https://open-std.org/JTC1/SC22/WG21/docs/papers/2025/n5007.pdf)

For a fixed-size numerical buffer, `std::array` or a reserved vector often needs no identity maps at all. When bounded inline storage is the requirement, `std::inplace_vector` keeps its elements inside the container object. For read-heavy sorted keys, the default vector-backed `std::flat_map` already provides a compact layout. None needs to be wrapped in another container merely to become fast. [inplace_vector](https://eel.is/c++draft/inplace.vector.overview) · [flat_map](https://eel.is/c++draft/flat.map.overview)

## Where the Magic Container earns its storage

**Repeated dense passes.** Particle updates, temporary effects and component systems often touch nearly every live value. Packing eliminates holes from the main loop. An array of structs is useful when each update consumes the whole record; parallel arrays can reduce memory traffic when a pass uses only a few fields.

**Frequent arbitrary deaths.** If objects expire throughout a vector, an ordered erase repeatedly shifts suffixes. Replacing that operation with a tail swap changes its bookkeeping from linear to constant time. A vector that already uses swap-and-pop has the same removal bound; the extra maps solve the retained-identity problem.

**References between systems.** A renderer, a spatial index and an editor can hold the same handle while the object's dense position changes. Add a generation to the slot when a handle may survive deletion. Raw reusable IDs in the minimal ports do not reject stale references. The [slotmap documentation](https://docs.rs/slotmap/latest/slotmap/) explains the related versioned-key and dense-storage tradeoffs.

**Predictable storage reuse.** Fixed reserved storage avoids one payload allocation per birth. Pool bookkeeping remains bounded, although user-defined object operations and synchronization can still introduce latency.

Good candidate workloads include short-lived particles and projectiles, active entity/component pools, changing spatial-tree nodes, and editable graph records. The common question is whether the application updates much of the live set while its membership changes.

## Where another representation is simpler

**Order has meaning.** FIFO queues, sorted traversal and stable presentation order need their own ordering structure. Preserving order removes the direct tail-swap advantage.

**Addresses escape.** Foreign APIs, pointer-linked objects, nonmovable resources and long-lived references often need stable storage. A pool of pointers can keep pointees fixed, but it adds pointer chasing and does not make the pointees contiguous.

**Lookup dominates.** A vector index is already one direct access. A Magic handle adds a sparse-map access first. Arbitrary strings or large external keys still need a hash table or ordered index.

**Capacity greatly exceeds population.** Flat metadata follows `U`, not just `n`. A huge sparse external key space needs compact remapping, pages, or a different index. The simple full-permutation form also initializes all `U` map entries.

**Movement or destruction is expensive.** Constant bookkeeping does not make a large object's move or destructor cheap. The C++ reference constrains potentially throwing relocation; a more general implementation needs an explicit exception strategy.

**Mutation overlaps readers.** Updating a payload, two maps and a count is not one atomic operation. Use one owner, a lock, independent owner shards, or a published batch boundary. Generational handles detect stale identity; they do not make racing access safe.

## Useful structures built on the pool

The following are design deductions from the pool invariant. They describe expected costs, not measured performance claims or drop-in implementations of the standard types.

| Design | What the pool changes | What still costs work |
|---|---|---|
| Unordered vector with handles | Arbitrary removal becomes O(1) bookkeeping while live scanning remains O(n) | Growth can relocate storage; preserving order still costs O(n) edits |
| List with handle links | Pool allocation and an optional dense update pass | Known-handle edits are already O(1); following logical order remains linked O(n) traversal |
| Hash index + dense payloads | Payload scans become contiguous; IDs survive relocation | Key operations remain average O(1), worst O(n); hash index maintenance and rehashing remain |
| Bounded integer registry | Direct sparse lookup avoids hashing | O(U) index space and initialization; it needs an API for externally supplied compact slots |
| Quadtree / octree / BVH | Node allocation and reclamation become O(1) pool operations | Path updates remain O(h); a query visits O(v + k) nodes/results; hierarchy quality still matters |
| Graph vertex and edge pools | Live records can move without breaking handle links | Vertex deletion processes its degree; traversal remains O(V + E) |
| Indexed priority queue | Stable record handles support cancellation and updates | Heap repair remains O(log n); the position index supplies the improvement over a linear search |

### Dictionary: keep keys and identity separate

Store `key → handle` in a hash index and `{key, value}` in the dense pool. Insertion first checks uniqueness, allocates a live payload, then publishes the index entry with a rollback policy if construction or hashing fails. Erasure removes the index entry before recycling the handle. A payload moved from the tail retains its handle, so its existing key mapping remains valid.

Key operations retain average constant-time behavior under the hash-table assumptions. Dense iteration may be faster when scanning payloads dominates; random key lookups gain an indirection and can lose. Erasing by handle still has to remove the corresponding hash entry. There is no general constant-time guarantee for arbitrary-key deletion in the combined structure.

### List: distinguish logical traversal from dense traversal

Store `previous` and `next` as handles. Before deleting a record, reconnect its neighbors. The pool then moves whichever tail record fills the gap; its handles remain unchanged. This preserves logical links while making it possible to update all records in dense physical order.

Those are two different traversals. Following the list still resolves links and may jump around the dense array. Independent pools also need a migration policy for cross-list transfers; the standard list's constant-time whole-list splice does not follow automatically.

### Trees and graphs: pool management is one layer

An octree still has to locate a leaf, subdivide, update ancestors and answer spatial queries. Packing nodes cannot repair an unbalanced hierarchy. Use a separate node pool and payload pool, with explicit parent/child handles.

For graphs, store backlinks if edges must be detached quickly from adjacency lists. Removing a vertex includes its incident edges; calling the vertex-pool erase function alone leaves dangling topology. A full traversal still touches vertices and edges. Dense aggregate passes may benefit even when pointer-dependent queries do not.

## How to test a proposed improvement

Keep payloads, live population, occupancy and operation sequence identical. Separate allocation, erase/insert churn, iteration and random lookup. Compare against a reserved vector with swap-and-pop when order is expendable, not only against ordered erase. Include a pooled allocator for node containers when allocation is the suspected bottleneck.

Measure total elapsed work, tail latency and peak memory, then check inverse mappings and payload values. Vary payload size, capacity-to-live ratio and deletion rate. A lower asymptotic cost matters when the changed operation is significant in the workload; otherwise cache misses, extra maps and synchronization can dominate.

The particle demo illustrates a large changing population. Its frame rate also depends on physics, rendering, memory bandwidth and compute backend. Isolated container benchmarks establish the container's contribution more directly.
