# Dictionary / map

Compose a hash index key → handle with a Magic Container of {key,value}. Add an order layer only when the API promises order.

Baseline: std::unordered_map / Python dict

| Method | Baseline | With Magic | Qualification |
|---|---|---|---|
| Find / contains key | Expected O(1); worst O(n) | Expected O(1); worst O(n) | Hash/equality work depends on key size; same assumptions. |
| Insert / assign | Expected amortized O(1) | Expected amortized O(1) | Rehashing and capacity growth can be O(n). |
| Erase by key | Expected O(1); worst O(n) | Expected O(1); worst O(n) | Hash index removal + constant pool bookkeeping. |
| Traverse all values | O(n) ordinary container model | O(n) dense scan | Potential locality improvement, not an O-class improvement. |
| Preserve insertion order | Required by Python dict | O(1) expected edits + O(n) ordered scan | Add handle-based prev/next links; dense order alone does not preserve insertion order. |

## single

```text
STORE: hash keyToHandle; pool of {key,value}
SET(key,value):
  if key in index: GET(index[key]).value ← value
  else:
    h ← pool.INSERT({key,value})
    insert index[key] ← h; roll back pool insert on failure
GET(key): return pool.GET(index[key]).value
ERASE(key):
  h ← index[key]; remove key from index
  pool.ERASE(h) // other key→handle entries need no repair

For Python-style order, also maintain linked order handles.
Without external handles, key→dense can omit sparse maps.
```

## multi

```text
Shard by hash(key); one owner per shard.
Route mutations and batch queries by key hash.
PARALLEL owners mutate their private index + Magic Container.
JOIN / publish a version before snapshot iteration.

Expected O(n+b) work; ideal O((n+b)/p) balanced phase.
Skewed hot keys and rehashing defeat simple scaling.
```

## gpu

```text
Flatten keys/values into supported numeric encodings.
Hash/group commands by key; deterministically resolve duplicates.
Build/update GPU hash index → stable handle.
Apply pool mutations in batch; publish index + pool together.

Expected linear batch work under bounded load assumptions;
worst-case hash probes remain linear per operation.
GPU map design is additional work, not one atomic increment.
```

## hybrid

```text
Choose an owner device from key hash/range.
Batch route queries; expose async handles/results.
Keep each key authoritative on one owner during an epoch.
Merge iteration streams only at an explicit snapshot boundary.

Hybrid helps large batches, not latency-sensitive single lookups.
Cross-device consistency needs a specified protocol.
```

## Tradeoff

Dense repeated value updates with arbitrary external keys and stable live identity.

Extra index + maps can be larger or slower than a flat hash table. Expected O(1) was already available. Python insertion-order semantics require extra machinery.
