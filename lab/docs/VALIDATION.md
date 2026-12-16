> HISTORICAL RECORD from the supplied boundary-aware edition. For this merged release, read ../../docs/VALIDATION.md. Counts below are not automatically rerun evidence.

# CASCADE v0.5 — boundary-aware plate validation

This is the record for **cascade-plate-modes.html**, not an inference from the old clipped-shape demo. A skip is not a pass. No physical-GPU speed or Firefox compatibility claim is inferred from software graphics.

## Plate model and numerical accuracy

| Test | Executed result | Record |
|---|---|---|
| Independent catalog generation | 162 disk eigenmodes; both rim conditions and radial biharmonic equation checked; 12 published clamped roots compared | plate-math-validation.json |
| Browser-library CPU evaluator | 256,318 assertions: all disk modes, interpolation, finite-difference gradients, square/rectangle edges, exact degeneracy, particle loss/retention, old-shape migration | plate-node-validation.json |
| Actual WebGL2 mode shader | 147,598 assertions; 170 fields × 289 query positions, plus CPU/GL particle evolution and live support changes | plate-webgl-validation.json |
| New boundary controls | 19 checks: allowed support pairs, equal square orders, disk n=0, three distinct support frequencies, grain-loss independence, save/load, legacy migration, mobile width and undistorted aspect ratio | plate-browser-validation.json |

The catalog generator's worst normalized rim-condition residual is **1.60e-15** (rounded upward), and its worst tested radial PDE residual is **4.10e-14**. These are Float64 analytical-Bessel evaluations of the generated roots, **not** the accuracy of browser Float32 arithmetic. The published clamped table is only four decimals; absolute root agreement is checked to **1.1e-4** in lambda.

The runtime Float32 radial table was compared with the saved Chebyshev representation at more than 243,000 interior radial samples. Worst absolute value discrepancy: **5.31e-8**; radial derivative: **1.14e-4**. Cubic Hermite interpolation is used. Known displacement/slope/regularity boundaries are set exactly where applicable; derivative/moment/shear constraints remain subject to numerical approximation.

Actual GLSL transform-feedback field queries versus the CPU evaluator had worst absolute displacement discrepancy **1.02e-6**, and worst absolute normalized-coordinate derivative discrepancy **5.62e-5**, across the tested positions/modes. These tolerances validate the field implementation; they are not claims about exact sand-contact physics or every possible point.

Square/rectangle sine fields satisfy their stated simply-supported problem analytically. Only the degenerate exchanged pair is mixed on the square. Unsupported free/clamped squares, rings, hexagons, center mounting, and arbitrary plate boundaries are not offered.

## Re-executed regression suites

| Suite | Executed result | Record |
|---|---|---|
| CPU packed pool | 2,909 checks; 30,000 randomized operations | cpu-validation.json |
| FPS pilot | 102 checks | adaptive-unit-validation.json |
| CPU scenes | 14,120 checks, including nodal settling and core orbit invariants | experiments-cpu-validation.json |
| CPU editors/lifecycle/indexes | 6,936 checks across the three retained geometries, exact births/losses, horizons, and spatial comparisons | limits-cpu-validation.json |
| WebGL2 pool | 48,620 checks; actual shader/readback path | webgl-validation.json |
| WebGL2 scenes | 119,996 checks; shrink/empty/refill, rendering, CPU comparisons | experiments-gpu-validation.json |
| WebGL2 editors/lifecycle | 42,152 checks | limits-webgl-validation.json |
| Integrated UI/workers/hybrid | 53 checks; real worker counts, packed/hole pools, WebGL2+CPU hybrid, pouring, galaxy tools, Auto, save/load, budgets, mobile width | limits-browser-validation.json |
| Startup contracts | 28 checks, including mocked validation failure | repair-unit-validation.json |
| Recovery | 17 scenarios; injected GPU failure and real WebGL2/CPU/Canvas2D replacements | repair-browser-validation.json |

The two geometry-dependent suites now have fewer cases because the unsupported hexagon/ring options were deliberately removed. The nodal convergence test starts a fresh distributed population for each selected mode; it does not treat grains concentrated on another mode's old nodes as a uniform initial condition.

## Execution environment and limits

Python/NumPy/SciPy for generation; Node for CPU tests; Chromium 144.0.7559.96 with ANGLE/SwiftShader software graphics for actual GLSL execution. CPU-worker tests execute real workers. Integrated concurrency is overridden to four to test deterministic Auto-worker selection; it is not a physical-core measurement.

**Not tested:** Firefox, physical GPU performance, long-running thermal/battery behavior, or direct file-URL launch in this managed environment. Browser policy blocks file/loopback navigation, so tests execute the exact standalone HTML with `set_content` and real embedded Blob workers. The current integrated tests reported no uncaught page errors or external runtime HTTP requests. Desktop/mobile screenshots were inspected; the tested mobile layout has no horizontal overflow.

**WebGPU/WGSL:** the new fields, lookup texture binding, 448-byte parameters and host upload path are implemented, but no usable WebGPU adapter is exposed in the content harness. The actual WebGPU branch was **not compiled or dispatched**. The shader regression report marks it skipped. Fault injection verifies fallback lifecycle, not shader validity. The successfully executed hybrid is **WebGL2 + CPU**, not WebGPU + CPU.

No new million-particle test was run for these revised plate fields. Historical large-count records are not included as evidence for this release. Performance should be measured locally using the lab's existing Auto and benchmark tools; numerical validity does not imply a particular FPS.

## Reproduction

Run `npm test`. With NumPy/SciPy installed, regenerate via `python3 tools/generate_plate_modes.py`. Rebuild the portable page with `python3 build.py`. Install Python Playwright and set `CASCADE_CHROMIUM` to a test Chromium executable, then run the browser/GL scripts listed in README.md. On a browser allowing a secure local origin and exposing a hardware adapter, the included served GPU runners provide an additional WebGPU validation route. A skipped WebGPU result must not be counted as successful execution.
