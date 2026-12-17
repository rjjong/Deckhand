# Deckhand

After completing application changes, deploy them to the server unless the user asks otherwise. Follow the deployment instructions in [docs/SERVER.md](docs/SERVER.md). Run `npm test` before `python3 scripts/server/deploy.py`, then verify the public version and health endpoints. Include the deployment-generated `version.json` with the source when committing.

## Release notes

- Before deployment, add the next release at the top of `CHANGELOG_HISTORY` in `src/features/releases.js`. Include its exact version, UTC release date and short player-facing notes covering all changes since the last deployment. Keep previous entries intact.
- Check `version.json` for the last built version. Deployment increments the build number automatically. A new major or minor series starts at zero. Recheck the target after a failed deployment because the attempt may have consumed a number.
- Use `npm run build -- --reuse-version` for local checks. Leave version reservation to the deployment script.
- Check Settings → Version & changelog and the update notice. The latest entry should match the deployed build, and returning players should see only releases newer than their last acknowledged version.

## Verification

Run the relevant Playwright tests for mobile and desktop when changing the interface. After deployment, compare public `https://mtgdeckhand.com/version.json` with the generated file and verify `https://mtgdeckhand.com/api/health`. For scanner changes also check `/api/scanner/status`. Keep credentials and user data out of logs and commits.
