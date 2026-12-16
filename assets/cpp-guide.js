// Practical C++ comparison. Standard guarantees are linked in references;
// Magic-backed designs are derived from the dense/sparse storage invariant.
'use strict';
window.MAGIC_CPP_GUIDE = {
  columns: ['Container', 'Access / find', 'Insert one', 'Erase one', 'Visit all'],
  notation: 'n = live values · U = reserved ID capacity · B = hive blocks. Positions or iterators are already known where stated. Payload moves, destruction, hashing and key comparison have their own costs.',
  qualification: 'A constant-time ID lookup is a different operation from finding an arbitrary key. All rows describe single-threaded containers; allocation and synchronization still matter.',
  rows: [
    {
      container: 'std::vector',
      lookup: 'O(1) index; O(n) value search',
      insert: 'Amortized O(1) back; O(n) middle',
      erase: 'O(1) back; O(n) middle',
      scan: 'O(n), contiguous',
      contract: 'Keeps sequence order and contiguous storage. Middle erasure shifts the suffix; growth can relocate every element.',
      magicUse: 'Use a Magic Container for an unordered population with frequent arbitrary deaths and retained IDs. A vector with swap-and-pop already erases in O(1); the inverse maps add identity after that swap.',
      reference: 'vector'
    },
    {
      container: 'std::deque',
      lookup: 'O(1) index; O(n) value search',
      insert: 'O(1) ends; O(n) middle',
      erase: 'O(1) ends; O(n) middle',
      scan: 'O(n), ordered',
      contract: 'Preserves sequence order and supports both ends efficiently. End insertion preserves existing references, though it invalidates iterators.',
      magicUse: 'A dense pool suits unordered live objects. It does not improve the queue contract: preserving FIFO order needs a separate queue or order index.',
      reference: 'deque'
    },
    {
      container: 'std::list',
      lookup: 'O(n) search / nth element',
      insert: 'O(1) at known iterator',
      erase: 'O(1) at known iterator',
      scan: 'O(n), linked order',
      contract: 'Insertion and erasing another element preserve references and iterators. Splicing can transfer elements without moving their values.',
      magicUse: 'Pooling can reduce allocation work and make unordered updates dense. Single-element insertion and deletion are already O(1); stable addresses and full splice semantics do not carry over.',
      reference: 'list'
    },
    {
      container: 'std::forward_list',
      lookup: 'O(n) search / nth element',
      insert: 'O(1) after known predecessor',
      erase: 'O(1) after known predecessor',
      scan: 'O(n), forward order',
      contract: 'A forward sequence with stable surviving references. Erasing an arbitrary element requires its predecessor, or an O(n) search for it.',
      magicUse: 'Use handles and explicit links when logical order matters, or scan the dense pool when it does not. The latter changes the sequence contract.',
      reference: 'forward_list'
    },
    {
      container: 'std::map',
      lookup: 'O(log n) by key',
      insert: 'O(log n), without a useful hint',
      erase: 'O(log n) key; amortized O(1) iterator',
      scan: 'O(n), sorted keys',
      contract: 'Unique keys, ordered traversal and range queries; inserting or erasing another element preserves surviving references and iterators.',
      magicUse: 'A pool can own tree nodes behind stable handles, but the ordered index still does the searching and balancing. Dropping the index loses the map contract.',
      reference: 'ordered'
    },
    {
      container: 'std::set',
      lookup: 'O(log n) by key',
      insert: 'O(log n), without a useful hint',
      erase: 'O(log n) key; amortized O(1) iterator',
      scan: 'O(n), sorted keys',
      contract: 'Unique keys in comparison order. Set iteration exposes keys without permitting mutations that would break that order.',
      magicUse: 'A bounded-integer sparse-set variant can make membership and edits O(1), using O(U) metadata. That changes the key domain and loses sorted traversal; the generic pool alone does not enforce value uniqueness.',
      reference: 'ordered'
    },
    {
      container: 'std::unordered_map',
      lookup: 'Average O(1); worst O(n)',
      insert: 'Average O(1); worst O(n)',
      erase: 'Average O(1); worst O(n)',
      scan: 'O(n), unspecified order',
      contract: 'Arbitrary hashable unique keys. References survive rehash; erasure preserves references to other elements and their relative iteration order.',
      magicUse: 'A key → handle hash index plus dense payloads keeps average O(1) key operations and may improve payload scans. It adds an indirection and gives up standard reference stability if values move.',
      reference: 'unordered'
    },
    {
      container: 'std::unordered_set',
      lookup: 'Average O(1); worst O(n)',
      insert: 'Average O(1); worst O(n)',
      erase: 'Average O(1); worst O(n)',
      scan: 'O(n), unspecified order',
      contract: 'Unique keys with hash/equality semantics, plus stable surviving references through insertion, rehash and erasure.',
      magicUse: 'For a controlled integer universe, a sparse-set variant can avoid hashing. For arbitrary keys, keep a separate uniqueness index; swapping payloads alone is not a set implementation.',
      reference: 'unordered'
    },
    {
      container: 'std::flat_map',
      lookup: 'O(log n) by key',
      insert: 'O(n)',
      erase: 'O(n)',
      scan: 'O(n), sorted keys',
      contract: 'Sorted keys and corresponding values in sequence containers. With the default vectors it already has compact storage, without node-style reference stability.',
      magicUse: 'Keep it for read-heavy sorted data. A dense hash-indexed design changes key operations to average O(1), but abandons sorted iteration and range-query behavior.',
      reference: 'flat_map'
    },
    {
      container: 'std::hive',
      lookup: 'O(n) search; no random access',
      insert: 'O(1)',
      erase: 'O(1); up to O(B) when a block empties',
      scan: 'O(n), skips erased slots',
      contract: 'A C++26 neighbor to the Magic Container: block storage, container-chosen insertion positions, and surviving addresses preserved by ordinary insertion and erasure. Library availability varies.',
      magicUse: 'Choose packed values when dense numeric passes and IDs matter most. Choose hive when surviving objects must stay at the same addresses. Neither representation dominates both workloads.',
      reference: 'hive'
    }
  ],
  replacement: {
    title: 'A specialized container, with its own contract.',
    text: 'The bare Magic Container cannot fully replace any of these standard containers while preserving its complete guarantees. It can replace an application’s restricted use of a vector, list or integer-key registry when unordered iteration, movable values and pool-issued handles are acceptable. The C++ reference is itself built from three std::vectors.'
  },
  strengths: [
    {title:'Dense iteration',text:'The hot loop visits n live values, with no tombstones in between. Numeric fields can also be stored in parallel arrays.'},
    {title:'Cheap arbitrary removal',text:'Erase by ID moves at most one other payload and repairs its reverse mapping. It does not shift the remaining sequence.'},
    {title:'Identity through relocation',text:'Other systems retain handles instead of dense positions. Resolving a live handle still finds the same object after unrelated deletions.'},
    {title:'Reusable storage',text:'Reserve capacity once, then recycle slots through repeated births and deaths. The small invariant is straightforward to test.'}
  ],
  weaknesses: [
    {title:'Order and addresses can change',text:'Swap-removal moves a surviving value. A raw pointer, iterator or dense index is not a durable identity.'},
    {title:'Metadata follows capacity',text:'Two index maps use O(U) storage. Huge external integer keys need remapping or a paged index, rather than enormous flat arrays.'},
    {title:'IDs need a lifetime policy',text:'The minimal ports reuse raw integers. Add slot generations to reject stale handles, and define generation overflow and pool ownership.'},
    {title:'Indirection and movement cost',text:'ID lookup adds a map read. Large payloads, expensive destruction and throwing moves can outweigh the bookkeeping advantage.'},
    {title:'No automatic indexing or concurrency',text:'Sorted order, arbitrary-key search, spatial queries and synchronization require separate structures or explicit execution phases.'}
  ],
  useCases: [
    {title:'Particles, projectiles and effects',text:'Update almost everything every frame; create and delete objects frequently; keep selected objects identifiable.'},
    {title:'Entity and component pools',text:'Stream through one component type while entity handles connect it to other systems. Multi-component joins still need their own layout.'},
    {title:'Dynamic spatial structures',text:'Own changing quadtree, octree or BVH nodes compactly while parent and child handles survive relocation.'},
    {title:'Editable graphs and active work sets',text:'Track changing records with handles, reclaim dead entries, and run dense passes over the live population. Keep scheduling order separately when required.'}
  ],
  compositions: [
    {
      name:'An unordered vector with handles',
      baseline:'std::vector: O(1) indexing, amortized O(1) append, O(n) ordered middle erase.',
      design:'Put payloads in the dense prefix; translate handles through the sparse map.',
      costs:'ID lookup O(1); reserved insert O(1); erase by ID O(1); full scan O(n). Geometric growth makes insertion amortized O(1), with occasional relocation.',
      benefit:'Frequent deletions no longer shift a suffix, and references can be expressed as IDs.',
      cost:'Iteration order and payload addresses change. A plain swap-and-pop vector already has constant-time removal; these maps supply identity.'
    },
    {
      name:'A list stored in a dense pool',
      baseline:'std::list already inserts and erases one element in O(1) at a known iterator.',
      design:'Store previous and next handles with each value. Relink neighbors before removing its pool slot.',
      costs:'Insert/erase at a known handle O(1); logical nth element O(n); logical traversal O(n). A separate unordered dense traversal is also O(n).',
      benefit:'Pool allocation and dense whole-population updates can help when list order is needed only occasionally.',
      cost:'Logical traversal still follows links. Standard reference stability and constant-time whole-list transfers between independent pools are not preserved.'
    },
    {
      name:'A dictionary with dense payloads',
      baseline:'std::unordered_map has average O(1) key operations and O(n) traversal.',
      design:'A hash table maps keys to stable handles; the Magic Container holds key/value payloads.',
      costs:'Key lookup/insert/erase stay average O(1), worst O(n); payload traversal stays O(n). Even erase by handle must remove the hash entry. Rehashing and pool growth remain occasional larger operations.',
      benefit:'Scan payloads contiguously, recycle their storage, and retain handles across payload compaction.',
      cost:'An extra index and indirection. Moving payloads breaks std::unordered_map reference guarantees; supporting those needs stable storage and gives up some locality.'
    },
    {
      name:'A bounded integer set or registry',
      baseline:'A hash set or map uses average O(1) key operations, worst O(n).',
      design:'Use a caller-supplied compact slot as the sparse index; check membership and maintain the dense inverse map.',
      costs:'Membership and reserved edits O(1); live traversal O(n); flat index storage and initialization O(U).',
      benefit:'Avoid hashing when the key universe is compact and controlled.',
      cost:'This is a related sparse-set API, not the pool-issued-ID API shown in the minimal ports. It is unsuitable for arbitrary 64-bit keys without another mapping layer.'
    },
    {
      name:'Quadtree, octree or BVH node storage',
      baseline:'Spatial insertion/update follows a path of height h; queries visit v nodes and report k results.',
      design:'Pool nodes and payloads. Store child, parent and leaf links as handles, and publish structural changes between traversals.',
      costs:'One node’s pool allocation/reclaim O(1); insert/update O(h); query O(v + k). Packing does not balance the tree or remove worst-case broad searches.',
      benefit:'Fewer separate node allocations, compact aggregate passes and links that tolerate node movement.',
      cost:'Traversal still has indirections and hierarchy maintenance. An already-flat static tree may gain nothing from two extra maps.'
    },
    {
      name:'A graph with pooled vertices and edges',
      baseline:'Adjacency lists visit O(V + E) records in a complete graph traversal.',
      design:'Pool vertices and edges; adjacency lists retain edge handles. Backlinks record each edge’s positions in the lists that reference it.',
      costs:'Pool edits O(1). Detaching an edge is O(1) with complete backlinks; deleting a vertex is O(degree), including its incident edges. BFS/DFS remains O(V + E).',
      benefit:'Churn-heavy graphs can reclaim records without invalidating unrelated logical links.',
      cost:'Every adjacency reference must be maintained. Dense storage alone does not make deletion of a connected vertex constant time.'
    },
    {
      name:'An indexed priority queue',
      baseline:'A binary heap has O(1) top and O(log n) insert/pop; a priority queue alone has no erase-by-ID API.',
      design:'Store records in a Magic Container and heap handles separately. Record each handle’s heap position.',
      costs:'Top O(1); insert, erase-by-handle and priority change O(log n) for heap repair; handle lookup O(1).',
      benefit:'Jobs and events can be updated or cancelled by handle without an O(n) heap search.',
      cost:'The gain comes from the position index; the pool does not remove heap repair. A plain indexed heap can provide the same bounds.'
    }
  ],
  references: [
    {id:'vector',label:'C++ vector: storage and modifiers',url:'https://eel.is/c++draft/vector'},
    {id:'deque',label:'C++ deque: modifiers',url:'https://eel.is/c++draft/deque.modifiers'},
    {id:'list',label:'C++ list: modifiers and splice',url:'https://eel.is/c++draft/list'},
    {id:'forward_list',label:'C++ forward_list: modifiers',url:'https://eel.is/c++draft/forward.list.modifiers'},
    {id:'ordered',label:'Ordered associative requirements',url:'https://eel.is/c++draft/associative.reqmts'},
    {id:'unordered',label:'Unordered associative requirements',url:'https://eel.is/c++draft/unord.req'},
    {id:'flat_map',label:'C++ flat_map: requirements',url:'https://eel.is/c++draft/flat.map.overview'},
    {id:'hive',label:'C++ hive: erasure and stability',url:'https://eel.is/c++draft/hive.modifiers'},
    {id:'hive-overview',label:'C++ hive: storage model',url:'https://eel.is/c++draft/hive.overview'},
    {id:'sparse',label:'Russ Cox: sparse sets',url:'https://research.swtch.com/sparse'},
    {id:'slotmap',label:'Slotmap: dense storage and versioned keys',url:'https://docs.rs/slotmap/latest/slotmap/'}
  ]
};
