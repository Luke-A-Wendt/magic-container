# MIT License. Nim 1.6+. Fixed-capacity Magic Container; no generation counters.
# Raw IDs are reusable; erase changes dense order. Reference-owned mutable pool.
# nim c -r --out:/tmp/magic_container_nim implementations/magic_container.nim
import std/options

type MagicContainer*[T] = ref object
  sparse, ids: seq[int]
  data: seq[T]

proc initMagicContainer*[T](capacity: int): MagicContainer[T] =
  if capacity < 0:
    raise newException(ValueError, "negative capacity")
  new(result)
  result.sparse = newSeq[int](capacity)
  result.ids = newSeq[int](capacity)
  result.data = newSeqOfCap[T](capacity)
  for i in 0 ..< capacity:
    result.sparse[i] = i
    result.ids[i] = i

proc len*[T](p: MagicContainer[T]): int = p.data.len
proc capacity*[T](p: MagicContainer[T]): int = p.ids.len
proc contains*[T](p: MagicContainer[T], id: int): bool =
  id >= 0 and id < p.ids.len and p.sparse[id] < p.data.len

proc insert*[T](p: MagicContainer[T], value: T): Option[int] =
  if p.data.len == p.ids.len:
    return none(int)
  let id = p.ids[p.data.len]
  p.data.add(value)
  some(id)

# A separate presence bit keeps valid nil reference/pointer payloads distinct
# from an absent ID, regardless of Option[T]'s representation for T.
proc get*[T](p: MagicContainer[T], id: int): tuple[found: bool, value: T] =
  if p.contains(id): (true, p.data[p.sparse[id]]) else: (false, default(T))

proc erase*[T](p: MagicContainer[T], id: int): bool =
  if not p.contains(id): return false
  let d = p.sparse[id]
  let last = p.data.len - 1
  let moved = p.ids[last]
  p.data[d] = p.data[last]
  p.ids[d] = moved
  p.ids[last] = id
  p.sparse[moved] = d
  p.sparse[id] = last
  p.data.setLen(last)
  true

# No structural mutation during iteration. Payload copy cost depends on T.
iterator pairs*[T](p: MagicContainer[T]): (int, T) =
  for d in 0 ..< p.data.len:
    yield (p.ids[d], p.data[d])

when isMainModule:
  let p = initMagicContainer[int](3)
  let a = p.insert(10).get
  let b = p.insert(20).get
  let c = p.insert(30).get
  doAssert a == 0 and b == 1 and c == 2 and p.insert(99).isNone
  doAssert p.erase(b) and not p.contains(b)
  doAssert p.get(c).found and p.get(c).value == 30
  doAssert p.insert(40).get == b and p.get(b).found and p.get(b).value == 40
  doAssert not p.erase(99) and not p.erase(-1) and p.erase(c)
  var values: seq[int] = @[]
  for id, value in p.pairs: values.add(value)
  doAssert values == @[10, 40]
  let zero = initMagicContainer[int](0)
  doAssert zero.insert(1).isNone and not zero.erase(0)
  type Box = ref object
    value: int
  let nullable = initMagicContainer[Box](1)
  var empty: Box
  let nilId = nullable.insert(empty).get
  doAssert nullable.get(nilId).found and nullable.get(nilId).value.isNil
  doAssert not nullable.get(99).found
  echo "PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]"
