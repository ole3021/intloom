# V2 package construction

`node packaging/build.mjs` snapshots this round's `harness/main.mjs`, `agent.mjs`, `visual.mjs`, frozen task specifications and rubric into nine self-contained capability packages. The experiment controller `kernel-driver.mjs` is excluded. It checks and builds the three Looms with the current CLI, runs the Original/Skill CLI help paths, and creates local npm archives. No model run or publication occurs.

`--prepare-only` writes package sources without checking, building or packing. It still requires the real `harness/main.mjs`; no simulated or placeholder harness is emitted.

The three Loom sources use SDK/Zod dependencies and managed process execution. A/C have Code entries. B has four flat Workflow Code steps, permitting Kernel to skip committed stages on eligible continuation. The custom harness remains responsible for professional agent coordination, Git mechanics, feature progress, tests and feedback. No native Agent or Skill is artificially added to the Loom definition.

Original and Skill package the same executable harness without a framework dependency. Skill includes a proper `SKILL.md`, public contract reference and executable script. An archive/CLI check is not evidence of Codex skill discovery; perform that separately.

The build emits `distribution/inventory.json` with archive files, SHA-256, compressed/uncompressed sizes, file inventories and hashes for every shared professional resource. Framework archives use `bun pm pack`, matching the repository's official archive test fixture so `workspace:*` dependencies become distributable versions. Capability archives use `npm pack --ignore-scripts`.

Development Looms may use a local `node_modules` symlink. That is not shipped. Fresh consumers must install the archives into a separate dependency tree, supplying local framework archives through npm overrides as necessary. Do not count developer-directory builds as independent consumption.

Package source generation may be repeated after intentional harness changes. Preserve prior run artifacts and record which resource hashes each formal run consumed. An archive hash changing after a run does not retroactively change that run's implementation.
