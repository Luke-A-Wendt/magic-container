> Retained model/engineering notes. Current merged-build tests and changed player defaults: ../../docs/VALIDATION.md and ../../README.md.

# Boundary-aware Chladni modes — v0.5

## Scope and correction

The former version clipped one square cosine field to every support. That did not solve each shape's plate eigenproblem. This release replaces the field, not just its outline.

The available pairs are: **square/simply supported**, **5:3 rectangle/simply supported**, and **disk/simply supported, clamped, or free rim**. Hexagons and annuli are removed. Free or clamped squares, arbitrary boundaries, central mounting clamps, material anisotropy, thickness variation, prestress, and loaded plates are not implemented. Importing an old ring/hexagon scene migrates it to the supported square with a notice.

Correctness here means agreement with the stated uniform, isotropic, small-deflection **Kirchhoff–Love thin bending plate** model, to measured numerical accuracy. It does not mean reproducing every laboratory mounting arrangement. In particular this is not the stretched-membrane wave equation.

## Governing equation and frequency

For thickness h, density rho, Young's modulus E, and Poisson ratio nu:

    D = E h^3 / [12 (1 - nu^2)]
    D ∇^4 w = rho h omega^2 w

The displayed dimensionless frequency is

    Omega = omega L^2 sqrt(rho h / D).

L is the rectangle/square width a, or the disk radius R. Hence Omega values from different shape families do not imply equal physical sizes. Real frequency would be

    f = Omega sqrt(D / (rho h)) / (2 pi L^2).

The interface does not fabricate Hertz without physical dimensions and material constants. Vibration strength changes the approximate grain drift, not the selected eigenfrequency.

## Simply supported square and rectangle

On every straight edge, transverse displacement and normal bending moment vanish: w = 0, M_normal = 0. Edges may rotate; this is not a clamp.

    w_nm(x,y) = sin(n pi x/a) sin(m pi y/b)
    Omega_nm = pi^2 [n^2 + (m a/b)^2]

The rectangle has b/a = 0.6; the field uses that actual coordinate transform. Orders n,m range from 1 to 12. At an edge the sine factors make both displacement and the normal moment vanish; the biharmonic eigenvalue follows by applying the Laplacian twice.

On a square only, the exchanged pair (n,m) and (m,n) is degenerate. The mixing slider selects

    w = cos(beta) w_nm + sin(beta) w_mn.

Every such combination remains an eigenmode at the same frequency. If n=m the implementation uses just one mode, rather than allowing a combination to cancel identically. The rectangle does not mix the exchanged pair, since their frequencies differ unless n=m. Other accidental degeneracies are not exposed as mixing controls.

## Circular disk: bending modes, not membrane zeros

Let r denote radius divided by R and n the angular order. The finite-at-center radial solution is

    w(r,theta) = [J_n(lambda r) + b I_n(lambda r)/I_n(lambda)]
                 cos[n(theta - alpha)] / normalization.

Y_n and K_n singular solutions are excluded at the center. The frequency parameter is Omega = lambda^2. The interface uses n=0..8 (nodal diameters) and m=1..6 (positive radial eigenvalue index). Axisymmetric n=0 modes are included; zero-frequency rigid translation/tilt modes are omitted. Disk orientation mixes only the degenerate cosine/sine angular partners.

The catalog fixes nu=0.30. For clamped rims the roots are independent of nu; supported/free roots depend on it. A freely vibrating disk has no artificial center clamp, pin, hole, or rigid-body oscillation imposed by this mode model.

For a radial function F and unit rim r=1 define

    L_n F = F'' + F'/r - n^2 F/r^2
    M[F] = L_n F - (1-nu)(F'/r - n^2 F/r^2)
    V[F] = (L_n F)' - (1-nu)n^2(F'/r^2 - F/r^3).

Up to common signs and stiffness factors, M and V are radial bending moment and effective Kirchhoff shear. Each rim supplies TWO conditions:

| Support | Conditions at r=1 |
|---|---|
| Simply supported | F=0, M[F]=0 |
| Clamped | F=0, F'=0 |
| Free | M[F]=0, V[F]=0 |

Set j=J_n(lambda), jd=lambda J_n'(lambda), and id=lambda I_n'(lambda)/I_n(lambda). The two basis columns at the rim are:

    displacement: [j, 1]
    slope:        [jd, id]
    moment:       [-lambda^2 j -(1-nu)(jd-n^2 j),
                    lambda^2   -(1-nu)(id-n^2)]
    shear:        [-lambda^2 jd -(1-nu)n^2(jd-j),
                    lambda^2 id -(1-nu)n^2(id-1)].

Select the two rows appropriate to the rim, find positive roots of their 2x2 determinant, and find the null-vector coefficient b. This is done independently for all three supports, not by reusing clamped roots. The regular Bessel basis analytically satisfies the plate PDE; residual tests evaluate it numerically as an independent check.

## Browser implementation

`tools/generate_plate_modes.py` uses SciPy Bessel functions and Brent root solving at build time. It creates 162 modes and Chebyshev representations of their radial functions. The browser itself needs no SciPy, download, network request, or eigensolver.

`src/plate-modes.js` reconstructs a 1,025-sample Float32 radial table containing value and first radial derivative. Cubic Hermite interpolation supplies both consistently. CPU and GPU paths consume the same table. GPU modes use an RGBA32F lookup texture, updated only when the mode/support changes. The lookup is about 16 KiB, shared across all particles; particle-loop complexity remains O(N).

CPU uses an analytic angular factor. GPU uses a complex-power recurrence for integer angular orders rather than relying on low-precision GPU atan approximations. A reduced-angle sine/cosine polynomial is used for square/rectangular GPU fields. Tests compare the actual shader values and gradients with the CPU evaluator; the nodal guide uses the same model, not a separately drawn picture.

All backends are wired to the new definitions. CPU and actual WebGL2 were executed. The new WebGPU/WGSL path is implemented but could not be compiled or dispatched in this environment; that is an explicit validation gap, not a pass.

## Grains are a separate approximation

Grains follow a damped, regularized drift toward low |w|, with user-controlled agitation and brush forces. There is no full grain/plate contact, elastic time-step solver, acoustic coupling, inter-grain collision, or excitation-amplitude response calculation. The modes are structural modes; the sand motion is illustrative.

“Grains may fall off” controls grain deletion, not mechanical support. A clamped edge can still lose grains. With retention enabled, reflection/projection uses the actual disk/rectangle/square boundary. With loss enabled, unsupported grains are removed and their IDs may be recycled. Falling is 2D removal, not a 3D trajectory. Pouring, active limits, erasing, and Auto FPS retain their existing semantics.

## Reproduce and inspect

    python3 tools/generate_plate_modes.py   # NumPy + SciPy, development only
    node tests/plate-modes.test.mjs
    python3 tests/plate-webgl.test.py       # Playwright + Chromium
    python3 build.py
    python3 tests/plate-browser.test.py

The numerical record checks the biharmonic equation and both rim conditions for every catalog entry, plus 12 published clamped-disk roots. Runtime tests check interpolation, gradients, square/rectangle boundaries, degeneracy, grain retention/loss, and migration. The WebGL2 test queries 170 fields at 289 positions each, including every disk mode and multiple square/rectangular configurations. See `VALIDATION.md` and the JSON records for actual results and execution limits.

## Primary references

1. Arango, J. and Reyes, C., *Stochastic models for Chladni figures*, Proceedings of the Edinburgh Mathematical Society, 59 (2016), 287–300. DOI: https://doi.org/10.1017/S0013091515000139 . Circular clamped/free bending eigenmodes, boundary equations, and clamped root table (pp. 291–293). The table has only four decimal places, sometimes truncated; the comparison tolerance is 0.00011 in lambda. The paper's sand transport is background, not a claim this implementation reproduces its entire model.
2. Dumond, P. et al., *Simplified setup for the vibration study of plates with simply-supported boundary conditions*, MethodsX 6 (2019), 2106–2117. https://pmc.ncbi.nlm.nih.gov/articles/PMC6812332/ . Simply-supported edge interpretation and rectangular frequency formula.
3. Leissa, A. W., *Vibration of Plates*, NASA SP-160 (1969). https://ntrs.nasa.gov/citations/19700009156 . General reference on plate geometries, supports, and frequencies; not counted as an independently checked numerical table in this release.
4. NIST Digital Library of Mathematical Functions, sections 10.6 and 10.29: https://dlmf.nist.gov/10.6 and https://dlmf.nist.gov/10.29 . Ordinary and modified Bessel derivative identities used by the generator.
