"""MagicContainer: fixed ID capacity, dense live values, recyclable integer IDs.

Invariant: sparse[ids[i]] == i for every i in [0, capacity).
For an in-range ID, membership is sparse[id] < len(values).
Erasing swaps the last value into the hole; iteration order is NOT stable.
An erased ID may be reused: a stale integer ID can alias a new value.
Use generation-tagged handles when IDs outlive the value they identify.
List append is amortized O(1); setup and index storage are O(capacity).
"""

from typing import Generic, Iterator, TypeVar

T = TypeVar("T")


class MagicContainer(Generic[T]):
    def __init__(self, capacity: int):
        if type(capacity) is not int or capacity < 0:
            raise ValueError("capacity must be a nonnegative integer")
        self.capacity = capacity
        self._ids = list(range(capacity))
        self._sparse = list(range(capacity))
        self._values: list[T] = []

    def __len__(self) -> int:
        return len(self._values)

    def contains(self, ident: int) -> bool:
        return (type(ident) is int and 0 <= ident < self.capacity
                and self._sparse[ident] < len(self))

    def insert(self, value: T) -> int:
        if len(self) == self.capacity:
            raise OverflowError("pool is full")
        ident = self._ids[len(self)]
        self._values.append(value)
        return ident

    def get(self, ident: int) -> T:
        if not self.contains(ident):
            raise KeyError(ident)
        return self._values[self._sparse[ident]]

    def erase(self, ident: int) -> bool:
        if not self.contains(ident):
            return False
        dense = self._sparse[ident]
        last = len(self) - 1
        moved = self._ids[last]
        if dense != last:
            self._values[dense] = self._values[last]
        self._ids[dense], self._ids[last] = moved, ident
        self._sparse[moved], self._sparse[ident] = dense, last
        self._values.pop()
        return True

    def __iter__(self) -> Iterator[T]:
        """Dense O(n) traversal. Do not structurally mutate during iteration."""
        return iter(self._values)

    def values(self) -> tuple[T, ...]:
        """An O(n) snapshot; iterate the pool directly to avoid copying."""
        return tuple(self._values)


if __name__ == "__main__":
    pool = MagicContainer[str](3)
    a, b, c = (pool.insert(value) for value in ("A", "B", "C"))
    assert (a, b, c) == (0, 1, 2)
    assert pool.erase(b) and pool.values() == ("A", "C")
    assert pool.get(c) == "C" and not pool.contains(b)
    assert pool.insert("D") == b
    assert pool.erase(c) and pool.values() == ("A", "D")
    assert not pool.erase(c) and not pool.erase(-1)
    try:
        MagicContainer[int](0).insert(1)
    except OverflowError:
        pass
    else:
        raise AssertionError("zero-capacity pool accepted a value")
    print("Python MagicContainer smoke test passed")
