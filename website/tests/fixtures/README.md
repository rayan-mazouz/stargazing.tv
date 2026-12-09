# Test fixtures

- `release.json`: a release manifest (the format in `packages/releases/src/release-manifest.ts`)
  with a build of each kind. The end-to-end suite's fake download bucket serves it, and the unit
  tests read it.
