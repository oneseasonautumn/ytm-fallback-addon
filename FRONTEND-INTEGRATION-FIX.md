# Frontend integration verification fix

The reported Svelte errors mean the frontend overlay was not present in the app checkout being checked. The add-on source itself contains both artwork exports and the labels module.

This update makes `scripts/integrate.mjs` verify the destination files immediately after copying them. It fails early with the exact target path if the exports are absent. The Windows workflow also verifies the four expected frontend files before running `npm run check`.

Replace the add-on repository's `scripts/integrate.mjs` and `.github/workflows/windows-single-installer.yml` with the versions in this package, commit, and rerun the workflow. Do not copy files manually into the upstream app checkout; the workflow creates that checkout and applies the overlay each run.

This addresses the three reported TypeScript integration errors. It does not establish that the remaining frontend, Rust, or installer build will pass.
