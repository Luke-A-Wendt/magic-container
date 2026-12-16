# Graph / ECS

Store vertices and edges in separate Magic Containers. Adjacency stores stable edge/vertex handles, never transient dense indices.

Baseline: Adjacency list / object graph

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Lookup vertex / edge by handle | O(1) with IDs | O(1) | Already available in indexed graph representations. |
| Add vertex / edge | Amortized O(1) | Amortized O(1) | Assumes adjacency capacity and no duplicate-edge search. |
| Erase known edge | O(degree) without unlink index | O(1) with endpoint back-links | An adjacency slot index, not packing itself, enables this improvement. |
| Erase vertex | O(degree(v)) with adjacency | O(degree(v)) | Every incident relation still has to be removed. |
| BFS / DFS | O(V + E) | O(V + E) | No asymptotic improvement to traversal. |
| All-entity component pass | O(V) live index / O(U) holes | O(V) | Dense ECS component pools need join/membership checks. |

## single

```text
Vertex pool: {payload, incidentEdges[]}
Edge pool: {aHandle,bHandle,posInA,posInB}
ADD_EDGE(a,b):
  h ← edgePool.INSERT({a,b,...})
  append h to a and b adjacency; store both positions
REMOVE_EDGE(h):
  swap-remove h from BOTH endpoint adjacency arrays
  repair adjacency positions on moved edge records
  edgePool.ERASE(h)
REMOVE_VERTEX(v): remove every incident edge, then v

Handle generation protects recycled vertices/edges.
```

## multi

```text
Freeze topology for a traversal epoch.
Parallelize frontiers with atomic visited marks or owner routing.
Deduplicate discoveries; compact the next frontier.
Owner threads commit topology changes between epochs.

O(V+E) traversal work; span depends on graph diameter/skew.
Dense storage does not remove graph dependencies.
```

## gpu

```text
Flatten adjacency into CSR for the frozen epoch.
Expand frontier edges in parallel, mark/discard duplicates.
Scan flags into the next frontier; publish between levels.
Apply mutation logs to Magic pools; rebuild topology as needed.

O(V+E) useful traversal work (algorithm dependent).
Synchronization, repeated edges and high-degree nodes matter.
```

## hybrid

```text
Partition vertices; maintain explicit boundary-edge exchange.
CPU/GPU expand owned frontiers concurrently.
Route cross-partition discoveries, join, then advance a level.

Cut edges and communication may dominate the speedup.
```

## Tradeoff

Dynamic identities and compact component/edge passes; small records can reference one another safely through relocation.

No O(1) vertex deletion when incident edges must be maintained. Compaction must not invalidate adjacency handles.
