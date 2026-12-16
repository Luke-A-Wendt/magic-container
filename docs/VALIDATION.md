# Magic Container 1.5.4 — features and source review

**December 16, 2026 (America/Chicago).** The opening presents reserved insertion, unordered removal by ID, ID lookup and stable live IDs, followed by direct O(n) dense traversal. Technical headings replace slogans. The interactive example, serial-first source browser, C++ comparison and lower reference sections retain their order and behavior.

## Source review

Reviewed the original video's complete public transcript and the author's linked C++ implementation. The page now distinguishes fixed-capacity raw-ID ports from the author's growable library with validity-aware handles. Source references identify ID recycling, growth, direct payload iteration and lookup indirection at the correct timestamps. See [SOURCES.md](SOURCES.md) and [PROVENANCE.md](PROVENANCE.md).

## Executed for this update

- 195 existing showcase integration checks passed: parent-script initialization, language and C++ selectors, interactive ID relocation/reuse/reset, and the retained player integration.
- The JavaScript reference passed 50,000 randomized operations covering insertion, erasure, stable live identity, full inverse mapping and raw-ID reuse.
- 208 static checks passed: local links and anchors, unique IDs, JavaScript parsing, 20 exact serial sources and 60 exact integration recipes. See [packaging-validation.json](packaging-validation.json).
- All 51 tracked files under `lab/` are byte-for-byte identical to version 1.5.3 (`995896877ae45333a5637eee8d5c9af68a409eb2`). The complete demo section, parent player host logic, and interactive toy/container scripts are unchanged. No simulation, rendering, compute selection, capacity policy or adaptive controller was regenerated or edited.
- Player SHA-256: `20a705aa4d20396e901ad60aaa6e9ea4c0e6c9a2dc1308a7a32f0e0c6c81f6e6`.

## Verification scope

This is a presentation and documentation update. The managed preview service reported `preview relay unavailable`; fresh browser layout and shader execution were not verified in this session. Existing integration checks run against the actual scripts in a host DOM harness; they do not measure physical-GPU throughput. The previous demo's tests and performance boundaries remain recorded below.

## GitHub Pages archive checks
The export script checks root placement, relative HTML/CSS/module/document links, all 20 serial sources and 60 integration recipes, and the generated player's embedded source parity. It verifies ZIP integrity and regenerates `FILES.sha256.json` for the files actually included.

These checks establish package completeness; they do not measure a physical GPU's particle throughput or establish a maximum frame rate. Historical browser captures and local execution logs are not part of this distribution.
