# Deckhand

After completing application changes, deploy them to the server unless the user asks otherwise. Follow the deployment instructions in [docs/SERVER.md](docs/SERVER.md). Run `npm test` before `python3 scripts/server/deploy.py`, then verify the public version and health endpoints. Include the deployment-generated `version.json` with the source when committing.
