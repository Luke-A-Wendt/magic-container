# Magic Container / Performance method (v1.5.3)

## One ceiling, one frame target

The live-particle card owns **Maximum population** and **Grow automatically**. Automatic growth is ON by default. Initial storage is up to **2,000,000 on desktop** and **100,000 on coarse-pointer devices**, reduced if needed to fit the available backend. These are starting sizes, not permanent limits. The numeric control always shows the actual selected reservation. **Apply** pins this value, disables storage growth and restarts particles while preserving the layout. Live FPS adaptation can remain ON. Population presets edit the same value.

The adjacent completed-FPS card owns **Auto ON/OFF** and the **15 / 30 / 60 FPS** target; Auto starts at 30 FPS. Live count, adaptive target, reserved ceiling, and drawn count describe different quantities. Display sampling changes only drawn count. The default draws every live particle; compute-only is an explicit rendering option.

The current player contains one waterfall-based **Magic Container demo**. **Edit layout** holds scene construction tools; **Settings** holds Physics, Population, Compute, Display, and Performance. The educational container/index benchmarks are separate measurements and do not cap the interactive population.

## Progressive Auto compute

The selector compares populations the device has actually completed, including the selected rendering work. A small-population latency winner need not have the highest throughput at a large population, so v1.5 increases the measured workload before choosing a profile. The implementation is in [compute-tuner.js](../src/compute-tuner.js), with integration and resource preflight in [app.js](../src/app.js).

### Candidates and matching conditions

Auto first compares eligible hardware **WebGPU and WebGL2** candidates. If any succeeds, CPU timing cannot displace it. CPU profiles with 1 / up to 4 / browser-reported maximum workers are compared only when no hardware GPU succeeds. Worker counts are deduplicated and capped at 32. Software graphics adapters are excluded from automatic GPU selection. Manual CPU, WebGPU, WebGL2 and hybrid remain available. Optional pressure physics excludes profiles that cannot compute that model. Unsupported or failed adapters are not successful measurements.

Each candidate reserves the **full selected capacity**, one candidate at a time. Physics, layout, substeps, drawing style/budget, and canvas pixel dimensions are matched. CPU-shard seeds vary with partitioning as they do during normal playback. Initialization, compilation, and buffer creation are excluded from step timings; submission, selected rendering, and completion synchronization are included. If Display is set to compute-only, that choice is retained and drawing is omitted.

Before allocation, the profile must fit backend/device limits and the estimate for the full reservation. The Auto allowance is 512 MiB desktop / 128 MiB coarse-pointer without a browser memory hint. With a hint it is bounded to 128–1024 MiB desktop / 64–256 MiB coarse-pointer; an explicitly confirmed larger reservation can raise it. The UI displays the actual budget. Automatic capacity may shrink to fit a supported fallback, while a manually pinned maximum stays exact. The candidate table explains exclusions. Temporary engines are destroyed sequentially. Explicit buffers exclude browser/driver overhead, so these estimates are not available-memory readings.

### Trial sequence

1. Start at up to **32K desktop / 8K coarse-pointer**, bounded by the selected ceiling. **Retest compute** uses the current population as its starting point, with a floor at the ordinary starter and a ceiling of **100K / 32K**, again bounded by the selected maximum.
2. Run **two warm-up epochs and four measured epochs** at the current population. The final epoch samples actual live and drawn counts. A live count below 98% of the request invalidates the candidate rather than scoring missing particles.
3. Record population, live/drawn counts, median, p90, individual durations, and whether p90 is within **94% of `1000 / target FPS`**. Only a completed in-budget trial supplies a confirmed population.
4. Increase the requested population when measured headroom permits, with bounded growth of up to 4× per round. An over-budget trial may be followed by one measured refinement between the known bounds. An extrapolated count is never used as a score.
5. Stop at the selected ceiling, near the budget, after refinement, after at most seven rounds, or after the cumulative measured-work guard is reached. An individual extremely slow step or engine error stops the candidate. These timing guards act after work completes.

The selector ranks the **largest confirmed population**, then p90 latency, then median latency. If no tested population meets the budget, it has no confirmed size and playback uses a conservative starting estimate/fallback. A scene without an emitter is not assigned a phantom particle-throughput score.

Cancellation is checked around asynchronous initialization, steps, yields, scoring, and cleanup. An interrupted candidate cannot become a successful result. Completed earlier candidates remain available when remaining tests are skipped. Fallback stays within the eligible profile set and applies that profile's worker/device settings.

Results are cached in memory for matching scene settings, reservation, rendering, target, and pixel dimensions. Changing workload settings can make a score stale. **Retest compute** returns to Auto selection; manual backend, worker count, and fixed hybrid-share controls remain available. This is a finite comparison, not exhaustive optimization of workers, GPU configuration, or CPU/GPU split.

## From calibration to playback

A fresh matching confirmed result supplies a starting population of approximately **94% of the measured count**, within the applied population bounds. This can exceed 250K desktop / 32K coarse-pointer: those older guards now apply only to extrapolated or unconfirmed starts. The selected ceiling still controls every allocation and live target. An explicit refill count takes precedence over automatic startup selection. See [runtime-policy.js](../src/runtime-policy.js).

Live feedback uses rolling completed-step intervals and p90 work duration. After roughly one second of observations, [auto-population.js](../src/auto-population.js) applies the following policy:

| Condition | Population action |
|---|---|
| Completed FPS is at least 96% of target and work is below 94% of budget | Grow; larger steps with ample headroom, small steps close to budget |
| Work exceeds 100% of budget or completed FPS falls below 93% of target | Reduce, within the selected minimum and maximum |
| Neither condition holds | Hold to reduce oscillation |
| An unusually slow completed step occurs | Apply prompt Auto recovery |

The live controller changes actual simulated population and keeps physics, substeps, rendering resolution and draw limits fixed. With **Grow automatically** enabled, a separate allocation policy can expand reserved storage. A vacuum temporarily suspends replenishment and ordinary growth feedback. Paused, hidden, and offscreen playback stops advancing; reset paths clear stale timing history.

### Storage growth

The implementation is in [capacity-policy.js](../src/capacity-policy.js) and the app’s epoch-boundary scheduler. Growth requires the live target to have reached the reservation, actual active count at least 98% of capacity, completed FPS at least 96% of target, and p90 work below 94% of the frame budget. It increases capacity by up to approximately 1.6×, rounded to blocks, within the displayed memory allowance, backend/device limits and the 20M build bound. It runs after the current epoch promise settles. Paused, hidden, offscreen, manually controlled and incomplete populations do not trigger growth.

Storage allocation restarts the particle state at its prior live count and keeps scene geometry. Allocation is separate from steady-state frame timing. A failed growth allocation restores the previous reservation and blocks further growth attempts until automatic growth is re-enabled. If the adapter fails as well, ordinary backend recovery may select another GPU or a CPU fallback with a smaller automatic reservation. This best-effort policy cannot determine free VRAM or guarantee the mathematical hardware maximum.

At 15 FPS, the base physics timestep is capped at 1/30 second, so model time advances at roughly half real-time. The population controller still uses the 66.7 ms frame budget selected by 15 FPS.

The 94% margin aims to use more available frame time while retaining some room for variation. Calibration excludes allocation and uses short samples; sustained heat, contention, browser scheduling, driver behavior, and later layout changes can alter performance. Neither a confirmed trial nor the Auto setting guarantees an exact FPS or the largest possible population under every condition.

## Keep the lifecycle comparison explicit

CPU workers store live data in Magic Containers and use swap-removal with generations. WebGPU uses resident batch compaction and ID recycling. **WebGL2 compatibility stores recyclable fixed slots** and uses transform feedback; it does not implement the same packed-container lifecycle. Hybrid overlaps independent CPU/GPU shards at a fixed split.

The default ballistic model tests particles against editable obstacles. It has no all-pairs particle-contact solver. Container operations, physics, rendering, and synchronization contribute separately to frame cost. The isolated storage and index benchmarks are the appropriate place to attribute differences to a particular data structure.

## Demo-local telemetry

Open **Performance** from the summary strip or Settings. Missing measurement scopes are labeled unavailable.

| Readout | Definition | Outside its scope |
|---|---|---|
| Completed FPS | Frequency of completed simulation epochs, including pacing | Display refresh and GPU utilization |
| Frame budget | Median completed-step wall time / selected frame budget; rolling p95 is also shown | CPU execution percentage |
| CPU worker work | Sum of timed synchronous physics and packing intervals across workers | Total browser/OS CPU use |
| Worker-duty estimate | Worker intervals / sum of workers × completed-frame intervals | Hardware busy counters; intervals can include preemption |
| Main-thread instrumented work | Instrumented synchronous submit/join/render-command regions | All UI, layout, garbage collection, and browser work |
| GPU compute/render | Optional, separately named timestamp-query intervals | Whole-device utilization, free VRAM, power, or temperature |
| Explicit buffers | Backend accounting for particle storage and staging | Total heap, resident RAM, and driver allocations |
| Particle-steps / second | Sum of live counts over completed epochs / elapsed interval | Equal work across different physics or rendering settings |

The window holds at most 180 samples. Missing/disjoint GPU timings and results older than 2.5 seconds are unavailable. Paused values are labeled last samples. CPU physics can still have GPU-render timestamps. Hybrid GPU timestamps describe the GPU-owned branch; CPU-shard drawing is excluded from that GPU value.

**Export measurements** downloads local JSON with sample definitions, selected backend, trial results, and the sample window. No telemetry is uploaded. This code does not treat a browser heap estimate as the simulation's total memory. Publication and verification boundaries are recorded separately in [the main validation record](../../docs/VALIDATION.md).

## Historical methodology

The v1.2–v1.4.1 selector compared two warm-up and six measured epochs at a small fixed population, then ranked lowest p90 latency. It allocated the trial population before initializing the selected engine at the full requested ceiling. Those results describe the earlier method, not the increasing full-reservation comparison above.

The v1.4 private release introduced measurement-based warm starts with 250K desktop / 32K coarse-pointer extrapolation guards and faster overload recovery. Its feedback growth threshold was 86% of the frame budget. V1.5 uses confirmed large-population measurements for startup and grows up to the 94% headroom threshold. Older multi-demo browser and compute-only records remain historical evidence.

## Browser references

The following references document the underlying API scopes; this release does not claim a fresh browser compatibility survey.

- [W3C WebGPU: timestamp queries and command timelines](https://www.w3.org/TR/webgpu/#timestamp-query)
- [Khronos WebGL2 timer queries: availability and disjoint results](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/)
- [W3C High Resolution Time: monotonic elapsed timers](https://www.w3.org/TR/hr-time-3/)
- [WHATWG HTML: reported logical concurrency](https://html.spec.whatwg.org/multipage/workers.html#dom-navigator-hardwareconcurrency-dev)
- [Legacy heap-measurement limitations](https://developer.mozilla.org/en-US/docs/Web/API/Performance/memory)
- [WICG Measure Memory: attribution and isolation](https://wicg.github.io/performance-measure-memory/)

GPU timers and memory APIs are capability-dependent. A backend can execute successfully without exposing GPU timestamps.
