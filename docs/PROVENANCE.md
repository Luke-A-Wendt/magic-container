# Source lineage

Built from the two user-supplied files `packed-container(1).html` and `cascade-plate-modes(1).html`. Original serial algorithms, all 20 ports, microbenchmark, field-guide chapters and physics model documentation are retained.

New material: unified dark site/player, abstract composition and execution explorer, language-specific acceleration recipes, C++/Python parallel examples, global-neighborhood worker/GPU adapters, source naming, navigation and packaging.

The original single-thread swarm/collision physics is preserved separately in serial-reference.html. The parallel collision variant is a snapshot-based Jacobi gather: not numerically identical to the original sequential in-place impulse order. All shards share the same neighborhood snapshot.

Historical validation notes under lab/docs describe prior editions. Only docs/VALIDATION.md records tests for this merged build.
