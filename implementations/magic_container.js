/**
 * Fixed ID capacity; dense generic values. Invariant: sparse[ids[i]] === i.
 * Erasure is swap-and-pop: order changes, but every remaining live ID works.
 * IDs are recycled. A stale integer ID can alias a later value (no generations).
 * Index arrays are preallocated; payload Array append is amortized O(1).
 * Use as an ES module. Iterate with `for (const value of pool)` without copying.
 */
export class MagicContainer {
  constructor(capacity) {
    if (!Number.isInteger(capacity) || capacity < 0 || capacity > 0xffffffff) {
      throw new RangeError('capacity must be an integer in [0, 2^32 - 1]');
    }
    this._capacity = capacity;
    this._ids = new Uint32Array(capacity);
    this._sparse = new Uint32Array(capacity);
    for (let i = 0; i < capacity; i++) this._ids[i] = this._sparse[i] = i;
    this._values = [];
  }

  get size() { return this._values.length; }
  get capacity() { return this._capacity; }
  get ids() { return this._ids.slice(); } // O(capacity) debug snapshot.
  get sparse() { return this._sparse.slice(); }
  get values() { return this._values.slice(); } // O(size) snapshot.

  contains(id) {
    return Number.isInteger(id) && id >= 0 && id < this.capacity
      && this._sparse[id] < this.size;
  }

  insert(value) {
    if (this.size === this.capacity) throw new RangeError('pool is full');
    const id = this._ids[this.size];
    this._values.push(value);
    return id;
  }

  get(id) {
    if (!this.contains(id)) throw new RangeError('ID is not live');
    return this._values[this._sparse[id]];
  }

  erase(id) {
    if (!this.contains(id)) return false;
    const dense = this._sparse[id], last = this.size - 1;
    const moved = this._ids[last];
    if (dense !== last) this._values[dense] = this._values[last];
    this._ids[dense] = moved;
    this._ids[last] = id;
    this._sparse[moved] = dense;
    this._sparse[id] = last;
    this._values.pop();
    return true;
  }

  [Symbol.iterator]() { return this._values[Symbol.iterator](); }

  assertInvariants() {
    if (this.size > this.capacity) throw new Error('live prefix exceeds capacity');
    for (let i = 0; i < this.capacity; i++) {
      if (this._ids[i] >= this.capacity || this._sparse[this._ids[i]] !== i) {
        throw new Error('inverse permutation is broken');
      }
    }
    return true;
  }
}

export function smokeTest() {
  const p = new MagicContainer(3);
  const check = (ok) => { if (!ok) throw new Error('MagicContainer smoke test failed'); };
  const [a, b, c] = ['A', 'B', 'C'].map(v => p.insert(v));
  check(a === 0 && b === 1 && c === 2);
  check(p.erase(b) && p.values.join('') === 'AC');
  check(p.get(c) === 'C' && !p.contains(b));
  check(p.insert('D') === b && p.values.join('') === 'ACD');
  check(p.erase(c) && p.values.join('') === 'AD');
  check(!p.erase(c) && !p.erase(-1));
  let full = false;
  try { new MagicContainer(0).insert('X'); } catch (e) { full = e instanceof RangeError; }
  check(full);
  check(p.assertInvariants());
  return true;
}
