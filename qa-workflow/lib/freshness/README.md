# lib/freshness/ — the Reconcile engine

Implements the freshness algorithm in
[`../../../docs/ai/architecture/qa-artifact-contract.md`](../../../docs/ai/architecture/qa-artifact-contract.md) §5.
Zero-dependency (built-in `crypto` only). Drift-shaped: the same fingerprint/invalidate core the
plugin's `drift` command can reuse for skills.

| Module | Exports | Purpose |
|---|---|---|
| `dag.js` | `DAG`, `BASELINE`, `topoOrder`, `dependentsOf` | artifact dependency graph (cascade edges + context) |
| `fingerprint.js` | `sha256`, `normalizeSnapshot`, `fingerprintTracker`, `fingerprintFigma`, `fileChecksum` (+ legacy `normalizeJira`, `fingerprintJira`) | source/artifact fingerprints |
| `reconcile.js` | `reconcile(qaState, live, io, opts)` | pure classifier → `{ reuse, stale, modified, conflicts, reasons, sourceChanged }` |

The story source is **`tracker`** (an Argus story snapshot, `story-snapshot/1`, built by
`automation/tracker`). `fingerprintTracker` is the one hash formula: the snapshot module and
`qa-cli fingerprint` both call it. Jira-era stories keep `sources.jira` and stay valid; `reconcile()`
accepts `live.tracker` or the legacy `live.jira`, and `qa-cli rebaseline` (operator-attributed) moves
their provenance across once they are linked to an Argus item.

`reconcile()` is pure (file checks injected via `io`) and fully unit-tested in `freshness.test.js`:
human-edit detection (edits win), conflict surfacing, cascade, clarifications materiality gate,
`version:`-bump and domain-change invalidation, topological ordering.
