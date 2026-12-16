# Magic Container 1.5.3 — GPU first and automatic storage growth

**December 15, 2026 (America/Chicago).** Auto compute compares compatible hardware WebGPU and WebGL2 first. CPU workers are used when no hardware GPU succeeds; manual CPU and hybrid controls remain available. Grow automatically starts enabled and expands the visible reservation when a full live population still has completed-frame headroom. The 2M desktop and 100K coarse-pointer values are initial reservations, not permanent automatic ceilings.

## Executed for this update

- The complete `npm test` suite passed, including real Node worker transport, container lifecycle, numerical models, telemetry, interactive teaching controls and application integration.
- 105 focused automatic-capacity checks passed, including growth beyond 2M, actual backend byte estimates, frame-time gates, epoch-boundary scheduling, fixed user ceilings, allocation restoration, low-memory startup and bounded GPU-to-CPU recovery. These execute the real application functions with controlled engine outcomes.
- 48 progressive selection checks passed, including GPU-first preference, WebGPU-to-WebGL2 fallback, CPU fallback only after GPU failure, interrupted selection, cleanup and measured warm starts.
- 195 existing full-page and teaching-widget integration checks passed.
- 205 static source/package checks passed: HTML links and anchors, IDs, JavaScript syntax, 20 exact embedded serial ports and 60 exact acceleration recipes. See [packaging-validation.json](packaging-validation.json).
- The standalone player and source browser were regenerated. The Pages exporter checks project-subpath links, current embedded player source, a root-level index, ZIP integrity, and each included file against a regenerated SHA-256 manifest.

## Performance and verification scope

The adaptive controller seeks the largest sustainable population within the selected FPS budget, backend limits and the displayed explicit-buffer allowance. The build permits up to 20M slots, with some device/API limits lower. Allocation restarts particle state at its previous live count while preserving geometry; a failed increase restores the prior reservation. Memory allowances are policy limits, not measurements of free GPU memory. Every live particle is submitted for drawing by default.

The managed preview service reported `preview relay unavailable`; fresh browser rendering, GLSL/WGSL execution and physical-GPU throughput were not verified in this session. The deterministic tests establish control flow, correctness and recovery behavior; they do not establish a guaranteed particle count or an exact hardware maximum. The current [performance method](../lab/docs/PERFORMANCE.md) explains the measurement scope.

## GitHub Pages archive checks
The export script checks root placement, relative HTML/CSS/module/document links, all 20 serial sources and 60 integration recipes, and the generated player's embedded source parity. It verifies ZIP integrity and regenerates `FILES.sha256.json` for the files actually included.

These checks establish package completeness; they do not measure a physical GPU's particle throughput or establish a maximum frame rate. Historical browser captures and local execution logs are not part of this distribution.
