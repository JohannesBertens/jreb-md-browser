# Releasing md-explorer

## GitHub and Homebrew

1. Date the new entry at the top of the [changelog](../CHANGELOG.md) and link the release tag. Set the same stable version in Cargo.toml and package.json. Update all four optional dependency URLs and the pinned examples in README.md. Refresh the locks with `cargo check` after installing the assets and `npm install --package-lock-only --ignore-scripts`. The new GitHub package URLs become available when the release is live.
2. Run the [development checks](../README.md#development). Commit the changes and push main. Tag that commit with the corresponding version, for example `git tag v0.7.0 && git push origin v0.7.0`.
3. Watch the [native workflow](../.github/workflows/native.yml). All four builds must pass before publishing. The workflow bundles the tested executables and notices, checks SHA-256 sums, uploads the archives and npm tarballs, then commits the Homebrew formula to main. It needs permission to write repository contents. Keep main at the tagged commit until the formula lands. If main advances, regenerate only the formula from the published archives with `bash packaging/formula.sh > Formula/md-explorer.rb` after downloading the tar.gz files to release/ and verifying their checksums.
4. Test the GitHub shortcut and Homebrew commands in the README. Check `md-explorer --version`. After publication, run `npm install --package-lock-only --ignore-scripts` to record the new archive integrity values, then verify `npm ci --omit=optional`. Run the local checks and commit any lockfile update on main. Homebrew uses this repository as a custom tap. The formula pins the three Unix archives by digest.

Treat published tags and archives as immutable. Cut a new patch release for changes.

## npm

GitHub downloads work independently of the npm registry. Registry publication is off until the repository variable `NPM_PUBLISH` is set to `true`.

Configure publishing access for `jreb-md-browser` and each platform name listed under optionalDependencies in package.json. For initial publication, use a short-lived granular npm write token authorized for automated publication as the Actions secret `NPM_TOKEN` in the `npm` environment. Never commit the token. For subsequent releases, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) on all five packages for JohannesBertens/jreb-md-browser, workflow `native.yml`, environment `npm`, with direct publish enabled. Remove the bootstrap secret after switching.

Once enabled, new version tags automatically publish to npm after GitHub publication. To publish an existing release or resume a partial npm publish, run `gh workflow run native.yml --ref v0.7.0` with the desired tag. The job downloads that release, verifies the tarballs, publishes platform packages first and publishes the launcher last. Existing versions must match the released tarballs byte for byte. Test with `npx --yes jreb-md-browser@0.7.0 --version` from outside the checkout.
