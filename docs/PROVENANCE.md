# Source lineage

Built from the two user-supplied files `packed-container(1).html` and `cascade-plate-modes(1).html`. Original serial algorithms, all 20 ports, microbenchmark, field-guide chapters and physics model documentation are retained.

New material: unified dark site/player, abstract composition and execution explorer, language-specific acceleration recipes, C++/Python parallel examples, global-neighborhood worker/GPU adapters, source naming, navigation and packaging.

The original single-thread swarm/collision physics is preserved separately in serial-reference.html. The parallel collision variant is a snapshot-based Jacobi gather: not numerically identical to the original sequential in-place impulse order. All shards share the same neighborhood snapshot.

Historical validation notes under lab/docs describe prior editions. Only docs/VALIDATION.md records tests for this merged build.

## Relationship to the original container

The mechanism is explained in Pezzza's Work, [The magic container](https://www.youtube.com/watch?v=L4xOCvELWlU). Its description links to the author's [StableIndexVector](https://github.com/johnBuffer/StableIndexVector), whose [C++ header](https://github.com/johnBuffer/StableIndexVector/blob/main/index_vector.hpp) implements dynamic growth, recycled raw IDs and handles with an explicit validity check.

The site's 20 serial implementations demonstrate a smaller fixed-capacity, raw-ID variant. They initialize the entire ID permutation; the author's growable implementation instead retains metadata for initialized IDs and extends it as required. Reserved allocation alone does not initialize those extra metadata entries. The payload prefix, inverse ID mapping and tail-removal mechanism are shared ideas, but the APIs and lifetime checks are not identical.

Version 1.5.4 rechecks the video transcript and author source, emphasizes the four features, and replaces presentation slogans with technical headings. It does not alter any file under `lab/`, the demo host controls, or the interactive example's container implementation.
