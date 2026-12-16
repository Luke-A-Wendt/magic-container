# CASCADE v0.5 models

## Waterfall

Gravity, drag, wind, obstacle contacts, source/drain surfaces, rotating kinematic paddles and a force brush. Swept segment crossing catches fast trajectories across thin barriers. Ballistic mode has no particle–particle contacts. Single-worker CPU and WebGPU additionally offer a grid-occupancy pressure approximation, not an incompressible fluid or exact collision solver. Multiworker, hybrid and WebGL2 deliberately use ballistic water because they do not share a global pressure field.

## Sand on boundary-specific plates

The field is now an eigenmode of a uniform isotropic Kirchhoff–Love bending plate. Square/rectangle edges are simply supported. Circular disks offer independently solved supported/clamped/free rim modes, at Poisson ratio 0.30. The rectangle uses its real 5:3 aspect ratio. Only equal-frequency square partners may be mixed. Disk modes combine ordinary and modified Bessel functions, not the zeros for a membrane.

Hexagon and ring options were removed. No arbitrary shape is shown using a clipped square field. The complete equations, allowed mode indices, numerical catalog generation, validation tolerances, and primary references are in **PLATE_MODES.md**.

Grain drift is still approximate. It uses a damped regularized gradient toward nodes, an optional small quiet band and agitation, and pointer forces. This is not a full vibration/granular-contact simulation. The nodal guide and the force evaluator share the same field. No Hz or physical excitation calibration is claimed.

Grain retention/deletion is independent of mechanical support. Open edges delete grains leaving the actual support; retention reflects/projects to that geometry instead. Uniform-area circular pouring, rate control, active limits, and automatic pouring retain their semantics. A tap requests a 1/60-second rate packet. Falling grains are removed from the 2D population, not rendered falling in 3D. Pouring outside an open support creates real grains that leave on the next update.

## Galaxy encounters and black holes

Two softened moving massive cores follow velocity-Verlet integration. Four microsteps per chosen particle substep provide core positions at the required endpoints. This host-side calculation has constant-size state. Stars are massless tracers and integrate the sum of core and fixed-black-hole accelerations:

`a(r) = Σ_i GM_i (r_i − r) / (|r_i − r|² + ε_i²)^(3/2)`.

The per-star integration runs on the selected backend. The two cores mutually attract; painted black holes affect stars but not the cores or each other. A black-hole object has independent configurable mass and absorbing radius, with softening `max(8, radius/2)`. A swept segment test removes stars that cross its absorbing circle. Calling this radius an event horizon is a visual interaction metaphor: no Schwarzschild-radius relation, relativity or lensing is solved.

Stars are also removed when farther than the culling radius from the mass-weighted two-core center. Zero disables culling. Being offscreen alone does not delete a star. Exponential zoom maps slider value `v` to `10^v`, approximately 0.005–31.6×, about the overall system center. Brush coordinates are inverse-transformed into world space.

Disk presets initialize approximate circular orbits and stylized spiral arms. Painted stars receive the circular velocity about the nearer core plus that core's translation. The persistent gold/blue ID hash tracks origin for initial disks; for arbitrary brush-created stars it is only a stable visual tag, not a computed original disk. Painting, culling, absorption and Auto change the sampled distribution. Turn off Auto/top-up for fixed-population trajectory comparisons.

This is a 2D restricted model. There is no mutual star gravity, gas, dark matter halo, stellar contacts, dynamical friction, physical billion-year scale, or guaranteed merger. A tree does not make the already-constant two-core force evaluation asymptotically faster. A full self-gravitating Barnes–Hut or particle-mesh model would be a different solver and require different correctness tests and cross-shard communication; it is not silently substituted here.

## Model complexity

Water with S obstacles and K substeps is O(N S K), aside from grid creation in pressure mode. Sand is O(N K). Galaxy is O(N (2+B) K), where B is the number of painted black holes, at most 64. Rendering, synchronization and births add separate costs. Memory-fit and point count are not sustained-frame-rate guarantees.
