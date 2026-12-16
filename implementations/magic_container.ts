/**
 * Fixed ID universe, dense live prefix, and inverse permutations.
 * sparse[ids[i]] === i for ALL capacity entries, including the free suffix.
 * Stable live IDs; unstable iteration order. Deleted IDs can be reused.
 * No generations: a stale integer ID can alias a new value.
 * Array.push is amortized O(1); typed index arrays are preallocated.
 */
export class MagicContainer<T> implements Iterable<T> {
  readonly capacity: number;
  private readonly _ids: Uint32Array;
  private readonly _sparse: Uint32Array;
  private readonly data: T[] = [];

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 0 || capacity > 0xffffffff) {
      throw new RangeError('capacity must be an integer in [0, 2^32 - 1]');
    }
    this.capacity = capacity;
    this._ids = new Uint32Array(capacity);
    this._sparse = new Uint32Array(capacity);
    for (let i = 0; i < capacity; i++) this._ids[i] = this._sparse[i] = i;
  }

  get size(): number { return this.data.length; }
  get ids(): Uint32Array { return this._ids.slice(); }
  get sparse(): Uint32Array { return this._sparse.slice(); }
  get values(): T[] { return this.data.slice(); }

  contains(id: number): boolean {
    return Number.isInteger(id) && id >= 0 && id < this.capacity
      && this._sparse[id] < this.size;
  }

  insert(value: T): number {
    if (this.size === this.capacity) throw new RangeError('pool is full');
    const id = this._ids[this.size];
    this.data.push(value);
    return id;
  }

  get(id: number): T {
    if (!this.contains(id)) throw new RangeError('ID is not live');
    return this.data[this._sparse[id]];
  }

  erase(id: number): boolean {
    if (!this.contains(id)) return false;
    const dense = this._sparse[id], last = this.size - 1, moved = this._ids[last];
    if (dense !== last) this.data[dense] = this.data[last];
    this._ids[dense] = moved;
    this._ids[last] = id;
    this._sparse[moved] = dense;
    this._sparse[id] = last;
    this.data.pop();
    return true;
  }

  [Symbol.iterator](): Iterator<T> { return this.data[Symbol.iterator](); }

  assertInvariants(): boolean {
    if (this.size > this.capacity) throw new Error('live prefix exceeds capacity');
    for (let i = 0; i < this.capacity; i++) {
      if (this._ids[i] >= this.capacity || this._sparse[this._ids[i]] !== i) {
        throw new Error('inverse permutation is broken');
      }
    }
    return true;
  }
}

export function smokeTest(): boolean {
  const p = new MagicContainer<string>(3);
  const check = (ok: boolean): void => { if (!ok) throw new Error('smoke test failed'); };
  const [a, b, c] = ['A', 'B', 'C'].map(v => p.insert(v));
  check(a === 0 && b === 1 && c === 2);
  check(p.erase(b) && p.values.join('') === 'AC');
  check(p.get(c) === 'C' && !p.contains(b));
  check(p.insert('D') === b && p.values.join('') === 'ACD');
  check(p.erase(c) && p.values.join('') === 'AD');
  check(!p.erase(c) && !p.erase(-1));
  let full = false;
  try { new MagicContainer<number>(0).insert(1); } catch (e) { full = e instanceof RangeError; }
  check(full);
  check(p.assertInvariants());
  return true;
}
