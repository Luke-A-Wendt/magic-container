// Dart 3. Fixed ID capacity, dense values, inverse-permutation free suffix.
// Invariant: _sparse[_ids[i]] == i for every i below capacity.
// Erasure changes iteration order; all remaining live IDs still resolve.
// Deleted IDs are reused. Stale integer IDs can alias new values.
// Growable List.add is amortized O(1); the index lists have fixed capacity.
class MagicContainer<T> {
  final int capacity;
  final List<int> _ids;
  final List<int> _sparse;
  final List<T> _data = <T>[];

  factory MagicContainer(int capacity) {
    if (capacity < 0) throw ArgumentError.value(capacity, 'capacity');
    return MagicContainer<T>._(capacity);
  }

  MagicContainer._(this.capacity)
      : _ids = List<int>.generate(capacity, (i) => i, growable: false),
        _sparse = List<int>.generate(capacity, (i) => i, growable: false);

  int get size => _data.length;

  bool contains(int id) => id >= 0 && id < capacity && _sparse[id] < size;

  int insert(T value) {
    if (size == capacity) throw StateError('pool is full');
    final id = _ids[size];
    _data.add(value);
    return id;
  }

  T get(int id) {
    if (!contains(id)) throw RangeError('ID is not live');
    return _data[_sparse[id]];
  }

  bool erase(int id) {
    if (!contains(id)) return false;
    final dense = _sparse[id], last = size - 1, moved = _ids[last];
    if (dense != last) _data[dense] = _data[last];
    _ids[dense] = moved;
    _ids[last] = id;
    _sparse[moved] = dense;
    _sparse[id] = last;
    _data.removeLast();
    return true;
  }

  // Lazy dense iteration. Do not structurally mutate during iteration.
  Iterable<T> get values => _data.map((value) => value);
  List<T> snapshot() => List<T>.of(_data); // O(n) snapshot.
}

void main() {
  void check(bool ok) { if (!ok) throw StateError('smoke test failed'); }
  final p = MagicContainer<String>(3);
  final a = p.insert('A'), b = p.insert('B'), c = p.insert('C');
  check(a == 0 && b == 1 && c == 2);
  check(p.erase(b) && p.values.join() == 'AC');
  check(p.get(c) == 'C' && !p.contains(b));
  check(p.insert('D') == b && p.values.join() == 'ACD');
  check(p.erase(c) && p.values.join() == 'AD');
  check(!p.erase(c) && !p.erase(-1));
  var full = false;
  try { MagicContainer<int>(0).insert(1); } on StateError { full = true; }
  check(full);
  print('Dart MagicContainer smoke test passed');
}
