function benchmarkWorkerProgram() {
  const clock = () => performance.now();
  const median = values => [...values].sort((a, b) => a - b)[values.length >> 1];
  function random(seed) {
    return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  }
  function trial(n, trace, ordered) {
    const ids = new Uint32Array(n), sparse = new Uint32Array(n), values = new Float64Array(n);
    for (let i = 0; i < n; i++) ids[i] = sparse[i] = values[i] = i;
    const start = clock();
    for (let k = 0; k < trace.length; k++) {
      const id = trace[k], d = sparse[id], last = n - 1;
      if (ordered) {
        // A stable-order dense array must shift values and repair moved IDs.
        values.copyWithin(d, d + 1);
        ids.copyWithin(d, d + 1);
        for (let j = d; j < last; j++) sparse[ids[j]] = j;
      } else {
        values[d] = values[last];
        const moved = ids[last];
        ids[d] = moved;
        sparse[moved] = d;
      }
      // The erased ID is immediately reused for the same payload in both cases.
      ids[last] = id;
      sparse[id] = last;
      values[last] = id;
    }
    const ms = clock() - start;
    // Validate complete state outside the measured region.
    for (let i = 0; i < n; i++) {
      if (sparse[ids[i]] !== i || values[i] !== ids[i]) throw new Error('Benchmark invariant failed');
    }
    return ms;
  }
  self.onmessage = () => {
    try {
      const results = [];
      const ops = 1000, samples = 5;
      const warm = Uint32Array.from({ length: 3000 }, (_, i) => (i * 7919) % 2000);
      trial(2000, warm, false); trial(2000, warm, true);
      for (const n of [10_000, 50_000, 100_000]) {
        const rng = random(0x12345 + n);
        const trace = Uint32Array.from({ length: ops }, () => Math.floor(rng() * n));
        const packed = [], ordered = [];
        for (let s = 0; s < samples; s++) {
          if (s % 2) { ordered.push(trial(n, trace, true)); packed.push(trial(n, trace, false)); }
          else { packed.push(trial(n, trace, false)); ordered.push(trial(n, trace, true)); }
        }
        results.push({ n, operations: ops, samples, packedMs: median(packed), orderedMs: median(ordered), packedSamples: packed, orderedSamples: ordered });
        self.postMessage({ type: 'progress', results: [...results] });
      }
      self.postMessage({ type: 'done', results, operations: ops, samples, method: 'One warm-up per strategy; alternating sample order; allocation and validation excluded; numeric payloads and typed-array mappings; 1,000 erase/reinsert pairs per sample.' });
    } catch (error) { self.postMessage({ type: 'error', error: error.message }); }
  };
}

