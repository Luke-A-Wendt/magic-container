# Sources and attribution

The supplied HTML files are the basis for the retained mechanism, ports and physical models. `PROVENANCE.md` distinguishes retained material from new design work. Composite-container algorithms are proposed designs, not claims that the named standard-library types use this implementation.

## Container and language contracts

- Original inspiration, Pezzza's Work, *The magic container*: https://www.youtube.com/watch?v=L4xOCvELWlU
- Author's repository, linked in the video description: https://github.com/johnBuffer/StableIndexVector
- Author's growable C++ implementation and validity-aware handles: https://github.com/johnBuffer/StableIndexVector/blob/main/index_vector.hpp
- Russ Cox, dense/sparse set representation: https://research.swtch.com/sparse
- Rust slotmap, dense layouts and finite version keys: https://docs.rs/slotmap/latest/slotmap/
- C++ vector modification costs: https://eel.is/c++draft/vector.modifiers
- C++ linked-list guarantees: https://eel.is/c++draft/list.modifiers
- C++ unordered-container average/worst-case requirements: https://eel.is/c++draft/unord.req.general
- Python sequence and ordered-mapping semantics: https://docs.python.org/3/library/stdtypes.html
- Python thread/runtime constraints: https://docs.python.org/3/library/threading.html and https://docs.python.org/3/howto/free-threading-python.html
- Eigen sparse storage / assembly: https://libeigen.gitlab.io/eigen/docs-master/group__TutorialSparse.html

### Video review

The public video transcript was reviewed on December 16, 2026. Relevant passages:

| Time | Topic |
| --- | --- |
| [0:20–0:29](https://www.youtube.com/watch?v=L4xOCvELWlU&t=20s) | Insertion, deletion, access and stable identification |
| [5:07–6:54](https://www.youtube.com/watch?v=L4xOCvELWlU&t=307s) | Vector/list traversal benchmarks, specific to the author's tests |
| [10:28–10:50](https://www.youtube.com/watch?v=L4xOCvELWlU&t=628s) | Tail removal and swap-and-pop |
| [11:16–12:35](https://www.youtube.com/watch?v=L4xOCvELWlU&t=676s) | Payload array, ID-to-position map and inverse map |
| [12:43–14:05](https://www.youtube.com/watch?v=L4xOCvELWlU&t=763s) | Removing a value and repairing both mappings |
| [14:12–14:48](https://www.youtube.com/watch?v=L4xOCvELWlU&t=852s) | Reusing IDs and extending all three arrays |
| [14:54–16:10](https://www.youtube.com/watch?v=L4xOCvELWlU&t=894s) | Direct payload iteration, lookup indirection and reallocation costs |

The site separates asymptotic guarantees from measured throughput. The video's vector/list timings are not a universal speedup claim for this container. The author-source link documents the fuller library; the Rosetta collection demonstrates the minimal fixed-capacity mechanism. See [PROVENANCE.md](PROVENANCE.md).

## Parallel work and spatial indexes

- Work-efficient prefix scan: https://developer.nvidia.com/gpugems/gpugems3/part-vi-gpu-computing/chapter-39-parallel-prefix-sum-scan-cuda
- Broad-phase subdivision and worst-case occupancy: https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-32-broad-phase-collision-detection-cuda
- WGSL synchronization scopes and memory model: https://www.w3.org/TR/WGSL/
- N-body hierarchy patterns: https://patterns.eecs.berkeley.edu/?page_id=193
- Barnes–Hut educational implementation discussion: https://www.cs.princeton.edu/courses/archive/fall05/cos126/checklist/barnes-hut.html

## Plate model

- Arango & Reyes, *Stochastic models for Chladni figures*: https://doi.org/10.1017/S0013091515000139
- Dumond et al., *Simplified setup for the vibration study of plates with simply-supported boundary conditions*: https://pmc.ncbi.nlm.nih.gov/articles/PMC6812332/
- Leissa, *Vibration of Plates*, NASA SP-160: https://ntrs.nasa.gov/citations/19700009156

The included `lab/docs/PLATE_MODES.md` explains how the supplied catalog and evaluator use these references. The new integration did not replace the user's boundary-aware model with clipped generic patterns. Sand dynamics remain an illustrative nodal-seeking model.

## Publishing

- GitHub Pages branch/root configuration: https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site

Runtime code, shaders and fonts are local. External references are links only and retain their respective copyrights. No video, third-party image or font binary is redistributed.


## Demo telemetry and backend calibration (v1.2)

See [PERFORMANCE.md](../lab/docs/PERFORMANCE.md) for browser primary references and the scope of every readout.
