# Test fixtures

- `release.json`: a release manifest (the format in `packages/releases/src/release-manifest.ts`) with a
  build of each kind. `just build` and `just website` build the website with it
  (`RELEASE_MANIFEST`), so the end-to-end suite and the development server list a release
  without reading the download bucket; the unit tests read it too.
