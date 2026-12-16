<?php
declare(strict_types=1);

/**
 * Fixed ID capacity. sparse[ids[i]] === i across the full capacity.
 * Swap-and-pop keeps live payloads in a dense logical prefix.
 * IDs survive movement, but erased IDs can be reused: no generation safety.
 * PHP arrays are ordered hash tables, not contiguous raw-value arrays.
 * This is a semantic reference, not a native-memory performance equivalent.
 */
final class MagicContainer implements IteratorAggregate
{
    private array $ids = [];
    private array $sparse = [];
    private array $data = [];

    public function __construct(private int $capacity)
    {
        if ($capacity < 0) throw new InvalidArgumentException('negative capacity');
        for ($i = 0; $i < $capacity; ++$i) {
            $this->ids[$i] = $this->sparse[$i] = $i;
        }
    }

    public function size(): int { return count($this->data); }
    public function capacity(): int { return $this->capacity; }

    public function contains(mixed $id): bool
    {
        return is_int($id) && $id >= 0 && $id < $this->capacity
            && $this->sparse[$id] < $this->size();
    }

    public function insert(mixed $value): int
    {
        if ($this->size() === $this->capacity) throw new OverflowException('pool is full');
        $id = $this->ids[$this->size()];
        $this->data[] = $value;
        return $id;
    }

    public function get(int $id): mixed
    {
        if (!$this->contains($id)) throw new OutOfBoundsException('ID is not live');
        return $this->data[$this->sparse[$id]];
    }

    public function erase(mixed $id): bool
    {
        if (!$this->contains($id)) return false;
        $dense = $this->sparse[$id];
        $last = $this->size() - 1;
        $moved = $this->ids[$last];
        if ($dense !== $last) $this->data[$dense] = $this->data[$last];
        $this->ids[$dense] = $moved;
        $this->ids[$last] = $id;
        $this->sparse[$moved] = $dense;
        $this->sparse[$id] = $last;
        array_pop($this->data);
        return true;
    }

    public function values(): array { return $this->data; }
    public function getIterator(): Traversable { yield from $this->data; }
}

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    $check = function (bool $ok): void { if (!$ok) throw new RuntimeException('smoke test failed'); };
    $p = new MagicContainer(3);
    [$a, $b, $c] = array_map(fn($v) => $p->insert($v), ['A', 'B', 'C']);
    $check([$a, $b, $c] === [0, 1, 2]);
    $check($p->erase($b) && $p->values() === ['A', 'C']);
    $check($p->get($c) === 'C' && !$p->contains($b));
    $check($p->insert('D') === $b && $p->values() === ['A', 'C', 'D']);
    $check($p->erase($c) && $p->values() === ['A', 'D']);
    $check(!$p->erase($c) && !$p->erase(-1));
    $full = false;
    try { (new MagicContainer(0))->insert('X'); } catch (OverflowException $e) { $full = true; }
    $check($full);
    echo "PHP MagicContainer smoke test passed\n";
}
