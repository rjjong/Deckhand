# Deploying Deckhand

The deployment scripts target Ubuntu with Docker Engine and Compose.
Configure an SSH alias in your private SSH configuration. The examples use
`ubuntu-server`, the default for the deployment scripts. You can also pass a
different SSH host as the first argument to either Python command.

Use HTTPS for the public site. Set `BIND_ADDRESS` to a suitable interface on
your server and keep credentials, network details and backups outside Git.
Run development commands from the repository root.

## Deck combo catalog

Run `node scripts/build-deck-combos.mjs` from the repository root before a release to refresh the combo catalog. It reads the [Commander Spellbook bulk feed](https://json.commanderspellbook.com/variants.json) used for EDHREC combos and resolves interchangeable card requirements through Scryfall. You can also pass a local path to a downloaded `variants.json`. The script caches card lists under `var/` for 30 days.

Keep `assets/combos/deck-combos.json.gz` with the release. The server, browser and Android app all use this snapshot. No deck contents are sent to either data provider.

## Storage and configuration

```text
/srv/deckhand/
  .env                   Private API keys, LAN binding, data directory selection (0600)
  current -> releases/…  Active application release
  previous -> releases/… Previous successful release, after the first update
  releases/              Source archives, extracted source and per-release image tags
  data/deckhand.sqlite   Persistent sync records and server caches
  data/data-library/     Full supported Oracle catalogue and official rulings
  backups/               Private daily and pre-update backup archives (30 days)
```

`compose.server.yaml` replaces the development named volume with the server's
data directory. The app runs as UID 1000, matching the server user's UID.
The server's `.env` selects `/app/var/data-library` through `CONTAINER_DATA_DIR`.
Keep the shared environment file outside release directories. The local
database and card library persist across container restarts. Use the same
public origin across devices for account links and browser storage.

Frontend deployments generate a content-based build ID and automatically
replace each device's previous app-shell cache when it next connects. Devices
check at launch, on return/reconnect and every five minutes while visible.
The app refreshes at launch/return when safe, or offers **Update ready — reload**
while an editor, dialog, draft or life game is open. Decks, collections, settings,
saved games, card images and fonts remain stored. Offline devices update after
reconnecting. Devices predating this updater need one full refresh/relaunch to
load it; future deployments use the new process automatically.

Browser storage belongs to its address. Moving from localhost or HTTP to HTTPS
does not move local data. Export a backup and restore it at the new address, or
sign in to the same account when both origins use this server. Server backups
only contain browser data that has actually reached synchronization.

## Events on web and Android

The service shares the app database and account sessions. No extra container
or public port is needed. Forward authenticated POST requests to `/api/events`
and allow WebSocket upgrades at `/api/events/live`. The Android client sends
the session cookie and CSRF header on both. The socket only signals that data
has changed. Clients fetch the current state again and poll if disconnected.
Web browsers poll the same server state while the page is visible and sync
timers to the server clock. Keep the existing QR paths /g/draft and
/g/draft-CODE routed to the application. The browser reuses guest seats from
earlier links on the same device. Push notifications use the Android push
configuration or the browser’s registered Web Push subscription. Event
preferences let each player choose invitations, starts, pairings and scores.

When the organizer allows guests, an invitation opens a name form for
signed-out players. The organizer approves each seat. The guest credential
resumes the seat on that device. The saved name only prefills future requests.
Web clients forget the prefill when site cookies are cleared. Confirmed
participants can create a calendar entry locally. The end time is an estimate
based on the event settings and capacity.

Clearing event history hides completed and cancelled entries for the requesting
seat only. The shared results and pack records remain intact. Events awaiting
card returns stay on the organizer’s and relevant player’s dashboards.

Constructed events use the same invitations and guest credentials as drafts.
Casual events only track attendance and status. Professional events begin
with a timed round. Commander, Pauper Commander and PreDH use multiplayer
tables with one winner or a draw. Other formats use head-to-head Swiss.
Professional Commander requires a bracket from 1 through 5. Players confirm
the bracket for their paper deck when joining and after a bracket change.
Organizers confirm on behalf of guests they add. No deck list is required.

The server stores event deadlines in Unix milliseconds. Expired picks and
review periods advance from those deadlines after a restart. Starting a new
booster, pairing a round and ending the event require the organizer. Keep the
host clock synchronized. Event operations are separate from library sync.

Ghost players scan or search for each card before passing a booster or
building a Sealed deck. The organizer handles guests without phones.
Each booster must contain the configured number of cards, including duplicate
copies. The service validates printing IDs with the card catalog, then saves
the ordered list and finishes in `limited_packs` under the event, seat and
pack number. A corrected list replaces the earlier one during pack entry.
The player and current organizer can retrieve it from event history, even
after cancellation or return confirmation. Event deletion removes its lists.

Use the web app or Android 1.0.57 or later to record packs. Photos from earlier events remain
readable until return confirmation. The server accepts no new photo uploads.

## Accounts and recovery email

Account signup requires a verified sending domain and a Resend sending API key.
Follow the domain verification instructions in Resend and disable link
tracking for account emails. The configuration helper defaults to the
Deckhand domain. For a different deployment, configure your own sender
and public URL in the server environment.

Once verified, run this on the development PC:

```sh
python3 scripts/server/configure-email.py
```

The script reads the sending key using a hidden terminal prompt and writes only
`PUBLIC_URL`, `EMAIL_FROM`, `RESEND_API_KEY` and `TRUST_CLOUDFLARE_PROXY` into the
server's private `/srv/deckhand/.env` over SSH. It preserves other settings and
mode 0600. It does not print the key or copy it into a release. Deploy the account
release (or recreate its app container) afterward to load the settings. Development
can use the same environment keys locally; `.env` remains ignored by Git. Never
paste account passwords or API keys into chat or commit them.

For automatic sync diagnostics set `SYNC_REPORT_OWNER` in the server's private
`.env` to the developer's `accounts.id` and redeploy. The server looks up the
verified email at delivery. An empty value disables delivery. Manual feedback
continues to use the support inbox. Never put this ID in a client build.

Signed-in clients submit a small technical report through `POST /api/sync-report`
using their existing session and CSRF token. Reports include a failure code,
operation, stage, version, revision, pending count and filtered stack frames.
They exclude exception messages, user emails, credentials and library contents.
The server can attach its own stack for five minutes using an opaque reference
bound to the player's account. Server errors without a client report are queued
after 30 seconds. A revision conflict resolved by automatic retry stays silent.

Clients retry failed submissions on a later sync for up to 24 hours. The SQLite
outbox retries mail failures for up to 24 hours, clearing message text on success.
Matching reports are suppressed for an hour. Delivery is capped at six distinct
reports per player and 60 across the server in an hour.

Users create an account under **Menu → Account & sync**, verify their email,
then sign in on each device. Passwords are salted scrypt hashes in SQLite, never
reversibly encrypted. Recovery emails contain single-use 30-minute links and a
successful reset signs out every session. Session cookies use HTTPS, HttpOnly,
SameSite=Lax and CSRF protection. Cloudflare visitor IPs are trusted only when
they arrive through the internal Docker network and the proxy flag is enabled.

Guests can keep using Deckhand. Their Decks, Collection and Menu pages explain
that data is not saved in the cloud and can be lost without backups. Signing in
can copy guest data once; account workspaces stay separate when switching users.
Signing out returns to the guest workspace without deleting the account's local
cache. Signed-out or offline account edits remain on the device until sign-in
and sync succeed. The original legacy sync rows remain in SQLite; importing an
old sync code assigns its contents once to an authenticated account. Code-only
access to `/api/sync` is disabled. Back up SQLite before deploying this migration;
the normal deploy script does this automatically. It is safe to roll back the
application image: the additional tables do not modify the legacy schema.

The email setup still requires the operator to verify their domain and supply
a sending API key. Do not claim recovery works in production until those settings
have been loaded. Tests use an in-memory email sink, not real mail delivery.

References: https://resend.com/docs/dashboard/domains/introduction,
https://resend.com/pricing,
https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html,
https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html.

### Google sign-in

The public Google web client ID is configured for `https://mtgdeckhand.com`.
In Google Auth Platform, add that exact origin to the web client's Authorized
JavaScript origins. The Google Identity Services button uses a popup callback
and needs no client secret. The separate `/api/google-login` window lets the
main app retain scanner isolation. For local testing, set `GOOGLE_CLIENT_ID`
and `PUBLIC_URL` in the Node environment and authorize the matching localhost
origin. The server needs outbound HTTPS access to Google's public signing keys.

New Gmail and Workspace accounts can sign up directly. For other addresses,
verify the mailbox through Deckhand first. Existing users sign in by password
and choose **Link Google account** in **Account & Sync** with the same email.
The server stores the Google subject identifier. Password recovery email
can also set a password for accounts created with Google.

## Bug reports and feedback

Signed-in users can submit a title and message from Settings. The server
stores reports in SQLite and emails them to support@mtgdeckhand.com using
the configured Resend sender. Reply-To is the verified account email.
If delivery fails, the app tells the user the server retained the report. To read the most recent 50 reports from the development PC, run

```sh
ssh ubuntu-server python3 /srv/deckhand/current/scripts/server/feedback.py
```

The output includes account email addresses and user messages. Keep it private.

## HTTPS through Cloudflare

The optional Cloudflare connector forwards requests over the Compose network.
Configure your own hostname, DNS and access policies. Keep account certificates
and tunnel credentials off the public site. Check that the connector can
reach the health endpoint at `http://deckhand:3000/api/health`.

If Cloudflare Access is enabled, an expired session can leave cached decks and Scryfall card images
working while news and other server requests fail. Deckhand checks
`/api/health`, distinguishes a login redirect or HTTP 401 from an outage,
and offers **Sign in again**. This opens `/api/login` as a full navigation
outside the service-worker cache, then returns to the app after authentication.
The logo falls back to its cached image if the network requests a new login.
For an older installed version without this link, open
**https://mtgdeckhand.com/api/login** in that app or browser and sign in.
Do not clear browser storage to recover a login; it may contain unsynced decks.
Cloudflare documents the AJAX `X-Requested-With` header used to receive HTTP
401 instead of following a login redirect:
https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#ajax.

```text
/srv/deckhand/edge/
  compose.yaml             Separate connector service, copied from compose.cloudflare.yaml
  auth/.cloudflared/        Private Cloudflare account certificate for tunnel administration
  runtime/config.yml       Local tunnel ingress rules and UUID
  runtime/credentials.json  Private credentials for this tunnel only
```

The connector runs as UID 1000 with a read-only filesystem. It receives only
the runtime directory; the broader account certificate is not mounted into
the running connector. Runtime configuration and credentials are included in
the private daily backups. Account authorization can be renewed separately.

On the Ubuntu server:

```sh
bash /srv/deckhand/current/scripts/server/cloudflare-admin.sh list --name mtgdeckhand
bash /srv/deckhand/current/scripts/server/edge.sh ps
bash /srv/deckhand/current/scripts/server/edge.sh logs --tail 40
bash /srv/deckhand/current/scripts/server/edge.sh restart
```

Local ingress changes go in `edge/runtime/config.yml`, followed by a connector
restart. Update the connector image by updating `compose.cloudflare.yaml`,
copying it to `edge/compose.yaml`, and using `edge.sh up -d`. Application
deployments do not stop or replace the connector. Avoid removing the app's
Docker network while the connector is attached to it.

The tunnel target uses Docker DNS, so it does not depend on the host's LAN IP.
If moving the server to another VLAN changes its IP address, update
`BIND_ADDRESS` in `/srv/deckhand/.env` to the new LAN IP (or `127.0.0.1` for
localhost-only HTTP access), then recreate the app with `manage.sh up -d --wait`.
An existing container can remain healthy internally while its old host binding
and Docker network endpoint are unavailable after a network change. In that
case cloudflared can report `lookup deckhand ... server misbehaving`. Updating
the binding and recreating the app restores its network endpoint and service
name. Verify `/api/health` and the tunnel's `/ready` endpoint afterward.

The app manifest uses `crossorigin="use-credentials"` so its request includes
the browser login session. Verify authenticated installation on the actual
phone after enabling the public hostname. Save the existing HTTP origin's
account access or export an app backup before switching to HTTPS; browser-only
storage does not move automatically between addresses.

## Optional Moxfield decks

Inspiration shows Deckhand's public decks first. To append Moxfield decks,
request read-only public deck search and viewing access from support@moxfield.com
using your Moxfield account email. Set `MOXFIELD_USER_AGENT` to the assigned value
in the server's environment file and recreate the Deckhand service. Keep it
server-side. With the variable unset, Deckhand makes no Moxfield requests.

## Deploy changes from the development PC

Run these commands from your checkout.

```sh
npm test
python3 scripts/server/deploy.py
```

The deploy command packages the current working files, including uncommitted
customizations, without `.env`, databases, generated frontend bundles or dependencies.
The public CollectorVision models are prepared locally under
`assets/scanner/generated/`; these contain no user photos or private data.
The scanner catalog is downloaded automatically into persistent
`/srv/deckhand/data/scanner-catalog/` (inside the container: `/app/var/scanner-catalog/`).
It is checked at startup and every six hours, with verified incremental updates
and a retained last-good snapshot. Server matching receives the Milo1 embedding and set filters.
Android users can opt into on-device matching via the versioned binary download at
`GET /api/scanner/mobile`. The catalog digest and size are in the status response.
Camera photos stay on-device.
Inspect readiness/version with `GET /api/scanner/status`. A failed upstream check
retries after five minutes while existing catalog searches continue.
First startup needs internet access for the catalog download.
It reserves the next **Major.Minor.Build** number in the development checkout's
`version.json` before packaging. The image build and server startup reuse that
number, so a deployment increments only once. A new major/minor starts at build
zero; choose it with `npm run version:set -- 2.1` (or `3.0`) before deploying.
Failed attempts can consume a number. Commit the updated version file with the
source to preserve the counter in other checkouts. See
[app versions](DEVELOPMENT.md#app-versions) for local and Docker builds.
It uploads a new release, builds a tagged image on the server, makes a consistent
backup and waits for the container health check. The `current` link changes
only after success. A failed health check restores the previous image when
one exists. Old images and source archives are retained; no automatic image
pruning is configured.

The shared server `.env` is preserved during updates. Edit it over SSH to
change configuration, then recreate the container using the management command
below with `up -d --wait`. Do not print expanded Compose configuration or
container environment variables into issue reports: they may contain private credentials.

## Check, restart or roll back

```sh
ssh ubuntu-server
bash /srv/deckhand/current/scripts/server/manage.sh ps
bash /srv/deckhand/current/scripts/server/manage.sh logs --tail 50
bash /srv/deckhand/current/scripts/server/manage.sh restart
curl --fail "http://${BIND_ADDRESS:-127.0.0.1}:3000/api/health"
```

After at least one successful update, switch back to the previous image with:

```sh
bash /srv/deckhand/current/scripts/server/rollback.sh
```

Rollback changes application files and keeps current data. If a future update
changes the database schema incompatibly, restore its pre-update database
backup as well. Never use `down -v` or delete the server's data directory as
part of an update.

## Backups

`deckhand-backup.timer` runs every day at 03:15 server time (UTC), with up to
15 minutes of random delay. Missed runs are handled after the server starts.
Each archive contains a verified SQLite snapshot, the card library, the
private environment file and the active image tag. The directory and archives
are private because sync data and API keys are included. Successful backups
remove completed archives older than 30 days.

```sh
python3 /srv/deckhand/current/scripts/server/backup.py
systemctl list-timers deckhand-backup.timer
journalctl -u deckhand-backup.service --no-pager -n 20
```

Copy archives to a different machine or disk for protection against server
disk failure. From this PC, for example:

```sh
mkdir -p -m 700 ~/.local/state/deckhand/server-backups
rsync -a ubuntu-server:/srv/deckhand/backups/ ~/.local/state/deckhand/server-backups/
```

To restore a trusted archive, extract it into a private temporary directory and
check `PRAGMA integrity_check` on its `deckhand.sqlite` before changing anything.
Make another backup, stop the app through `manage.sh stop`, replace the database,
and remove the stopped database's old `-wal` and `-shm` sidecars. Restore
`data-library/` if needed. Keep ownership UID/GID 1000 and file permissions 0600,
then run `manage.sh up -d --wait`. Restore `config.env` separately only when you
also intend to replace the server's API keys and configuration.

## Local AI and GPU acceleration

The app runs `qwen3:4b-instruct-2507-q4_K_M` through the private `ollama` Compose service.
Cloud inference is disabled. Model downloads live in `deckhand_ollama-models`; no model API is published to the LAN or Cloudflare Tunnel.
CPU operation works without NVIDIA drivers, but GPU acceleration is preferable for interactive use.

For NVIDIA acceleration, check that your hardware supports the configured model.
Review the driver installation script against your Ubuntu release before running it.

Driver installation requires interactive sudo authentication. The following commands are for installation or recovery:

```sh
ssh ubuntu-server
sudo bash /srv/deckhand/current/scripts/server/setup-gpu.sh
sudo reboot
```

After reconnecting:

```sh
bash /srv/deckhand/current/scripts/server/enable-gpu.sh
bash /srv/deckhand/current/scripts/server/manage.sh exec ollama ollama ps
```

The installer uses Ubuntu driver packages and the NVIDIA Container Toolkit.

It may install a newer Ubuntu kernel. It does not reboot or restart Docker automatically.
If Secure Boot reports an enrollment prompt, complete that at the server console before expecting CUDA to work.
`enable-gpu.sh` first tests `nvidia-smi` inside a GPU container, then writes `/srv/deckhand/gpu.enabled` and recreates only Ollama with `compose.gpu.yaml`.
A warmup request verifies that model weights use VRAM; failure restores CPU mode.
Deployment and management scripts retain the GPU overlay on future updates. Remove that flag and recreate Ollama to return to CPU operation.
The model volume is unchanged and does not need downloading again.

The Judge page requests a streamed response with `Accept: text/event-stream`.
Ollama produces NDJSON tokens; the backend emits readable answer/explanation
progress and a final result after parsing and checking citations. Heartbeats
keep the connection active while the model reads the prompt. Cache hits and
early errors retain ordinary JSON responses. Leaving the page aborts the
request, including active local inference. Failed or incomplete
streams show the rules fallback and are not cached as completed rulings.

Public Judge protection defaults to **10 new questions per account per day**, a
**30-second cooldown**, and **100 new questions per day across the server**.
Guests have a separate allowance per browser/IP. All daily budgets reset at
midnight UTC. Configure `JUDGE_DAILY`, `JUDGE_GLOBAL` and
`JUDGE_COOLDOWN_SECONDS` in `/srv/deckhand/.env`, then deploy or recreate the app.
Counts and cooldowns persist in SQLite; no schema migration is needed.

The Judge runs one inference at a time. Concurrent requests receive an immediate
busy response. The Judge page shows live availability
without exposing questions, identities or answers, and polls only while visible.
Busy requests, unavailable-model responses and cached rulings do not use a
question; accepted generations count even if their output is invalid or cancelled.
Cached rulings remain available after a daily budget is used.

Known accuracy limitation: a live multipart test about zero toughness and
indestructible produced an answer that contradicted its own explanation.
Prompt-only consistency instructions did not resolve that case and were not
retained. Citation validation checks references, not the truth of a ruling;
streaming does not change model accuracy. Prefer one ruling per question and
verify it against the supplied official rules.

### Android Playgroup notifications

The signed Android build reads the Firebase client configuration from
`~/.config/deckhand/google-services.json` for `com.mtgdeckhand.app.preview`.
Without it the app uses scheduled checks. Keep the service account key separate
from the Android build. Set `FCM_SERVICE_ACCOUNT_B64` in the private server
environment to base64-encoded service account JSON for the same project.
The server uses `client_email`, `private_key` and `project_id`. Grant the
service account Firebase Cloud Messaging API Admin and enable the FCM API.

After upgrading, open the signed-in app with notifications allowed to register
this installation. Playgroup pushes contain only a refresh signal. The device
retrieves pending requests and comment details using its current session.
Signing out removes the registration. Devices without Google Play services
still use scheduled checks.
