"""Multi-core demonstration using processes, not a claim about Python threads.
Each task owns its pool. Coarse tasks return small results, not all payloads.
Run: python3 implementations/parallel/python_processes.py
"""
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path
import os
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from magic_container import MagicContainer

@dataclass
class Particle:
    x: float
    velocity: float = 1.0

def owned_shard(owner: int) -> tuple[int, int, float]:
    pool = MagicContainer[Particle](4096)
    handles = [pool.insert(Particle(float(i))) for i in range(3000)]
    for _ in range(12):
        for particle in pool:
            particle.x += particle.velocity / 30
        assert pool.erase(handles.pop())
        handles.append(pool.insert(Particle(0)))
    return owner, len(pool), sum(p.x for p in pool)

if __name__ == '__main__':
    count = min(4, os.cpu_count() or 1)
    with ProcessPoolExecutor(max_workers=count) as executor:
        result = list(executor.map(owned_shard, range(count)))
    assert sum(n for _, n, _ in result) == count * 3000
    print(f'PASS {count} task-owned shards, {count * 3000} live values')
