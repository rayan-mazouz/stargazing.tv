# Test fixtures

- `release.json`: a release manifest (the format in `src/lib/releases/release-manifest.ts`) with a
  build of each kind. `just build` and `just website` build the website with it
  (`RELEASE_MANIFEST`), so the end-to-end suite and the development server list a release
  without calling GitHub; the unit and component tests read it too.
