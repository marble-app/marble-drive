# Running it somewhere

> Package the host, mount a volume at the drive root, put HTTPS and a domain in
> front of it. Nothing about the format changes, because the format never named a
> server in the first place.
>
> — the `k-box` card

```
cp .env.example .env      # put a real secret in it
docker compose up -d
```

The image holds the host and the Marble package. The drive is a volume. That
split is the point: nothing about a document depends on the image, so the
container can be replaced under a running drive and the files are still files.

## The gate

`MARBLE_DRIVE_SECRET` unset means an **open host** — anybody who can reach the
port can edit everything. That is right for a laptop and wrong for anything with
a domain in front of it, so the host says so at boot, every time, and
`docker compose` refuses to start without one.

With a secret set:

- `GET /gate` is a single form. It is the only HTML this host ships that is not
  a document.
- `POST /gate {"secret":"…"}` exchanges it for a signed cookie. Nothing is
  stored, so a restart does not sign anybody out and there is no session table
  to grow.
- The same secret works as `Authorization: Bearer …`, for a script or a backup job.
- `GET /health` answers before the gate, so a load balancer needs no secret.

The comparison is constant-time, over hashes of both sides so a length mismatch
leaks nothing either.

**The door, beside it** ([ACCOUNTS.md](ACCOUNTS.md)). People sign in at
`marbledrive.app`, and the edge hands their browser a pass for the drive,
signed with Ed25519, which the drive checks with public keys only
(`server/door.js`). Three settings turn it on for a drive:
`MARBLE_DOOR_KEYS`, `MARBLE_DOOR_NAME` and `MARBLE_DOOR_OWNER`. With them:

- the pass opens the drive as the passphrase's cookie does;
- a browser without either, through a tunnel or the edge, is sent to
  `https://marbledrive.app/enter`; at `127.0.0.1` it still gets the form;
- the form offers **Sign in with Marble Drive** above the passphrase.

`MARBLE_DRIVE_GATE=tools` then takes the passphrase out of the browser: the
form, `POST /gate` and the passphrase's cookie are refused to any request
that came through `cloudflared` (`Cf-Ray`), the edge (`X-Forwarded-Host`) or
another proxy (`X-Forwarded-For`, `Forwarded`). It still works at
`127.0.0.1`, as `Authorization: Bearer` for scripts, and as the agent's
browser pass. Without the door settings `tools` changes nothing, so it can
never lock a drive's only person out.

The passphrase was always meant to go at G2; the spec keeps it as the key for
scripts and the desk instead, and moves each drive's browsers off it one at a
time.

**Passkeys, beside it** (`server/passkeys.js`, `server/webauthn.js`). The
owner adds passkeys on the drive's **Passkeys** page (`/gate/passkeys`, under
Settings › Sign-in), and the gate then offers **Sign in with a passkey** above
the passphrase: Face ID or Touch ID with iCloud Keychain, Google Password
Manager, Windows Hello or a security key. A passkey belongs to the address it
was made at (`bryan.marbledrive.app`, or `localhost` at the desk); browsers
will not make one at an IP address or over plain http elsewhere. Under the
edge, one drive answers at three addresses: `<name>.marbledrive.app` through
the edge, and `pc-<name>` and `mac-<name>` through each machine's own tunnel.
A passkey made at any of them opens the others: the sign-in there asks for the
passkey's own address as its relying party, and the drive lists its other
addresses at `/.well-known/webauthn` (WebAuthn's related origins; Safari 18,
Chrome 128 and later), which the edge lets through before sign-in. A browser
without related origins (Firefox) is pointed at the passkey's address. The drive
keeps each one's public key in `.marble/passkeys.json` (mode 600) and checks
the ceremony itself, with no library: challenge, origin, address, the
user-verified flag and the signature (ES256, Ed25519, RS256). A sign-in gives
the same signed cookie as the passphrase, marked inside its signature as a
passkey's.

The page's switch, **Only a passkey opens the drive**, takes the passphrase
away from everything that is not on this machine: its form, its cookie and its
bearer are refused through `cloudflared`, the edge or any proxy, and only a
passkey's cookie or an app's key gets in. At `127.0.0.1` the passphrase still
works, so the owner can always get back in at the PC (and turn the switch off
there). It can only be turned on once a passkey exists for an address other
than localhost, and the last such passkey cannot be removed while it is on.

The iPhone app signs in with **Sign in with a passkey**: it opens
`/gate/app` in the system's sign-in sheet with a PKCE challenge, the owner
signs in there and allows it, and the sheet comes back on
`marble-drive://signed-in?code=…`. The app trades the code and its verifier at
`POST /gate/app/key` for a key (`mdk_…`) that it uses where it used the
passphrase. Keys are stored as hashes and listed under **Signed-in apps** with
a Sign out. When the drive turns the app's passphrase or key away (the switch
going on, a Sign out on that page), the app signs out and asks again, leading
with the passkey; its widgets and Live Activities follow it.

## From your own devices: Tailscale Serve

The drive stays on the machine it runs on, and your other devices reach it over
your tailnet. Serve holds an HTTPS certificate for the machine's tailnet name
and forwards to the host on loopback. Only devices signed in to your tailnet can
resolve or reach that name, so the gate is the second lock rather than the only
one. Funnel — the same thing, public — is deliberately not used: once an agent
runs on this machine, a passphrase form on the open internet is the whole of
what stands in front of it.

In `.env.local` (git-ignored, loaded by `npm run dev` and `npm run remote`):

```
MARBLE_DRIVE_SECRET=…     openssl rand -base64 32
PORT=4400
HOST=127.0.0.1
```

```
npm run dev                  the host, on 127.0.0.1:4400
npm run remote on            point https://<machine>.<tailnet>.ts.net at it
npm run remote check         what a device on the tailnet will see
npm run remote status
npm run remote off           this address only; anything else served is left alone
```

`remote on` refuses a host without a secret, without an explicit `PORT`, or
listening on anything but loopback. The port matters because Serve's config
lives in `tailscaled`: it survives restarts of the host and of the machine, and
a host that stepped to the next free port would leave it pointing at whatever
took this one.

The first time, Serve may not be enabled on the tailnet. `remote on` prints the
admin page that enables it; visit it once and run `remote on` again.

`remote check` asks, from this machine, the four things you would otherwise
find out on the laptop: `/health` answers, `/` without a cookie is sent to the
gate, the secret opens it, and a live event stream's first frame arrives through
the proxy (a buffered stream is a page that never hears an edit). Over https it
also checks that the gate's cookie comes back `Secure`.

The cookie is `Secure` per request: set when the request came from loopback
with `X-Forwarded-Proto: https`, which is what Serve sends, and not set on
`http://localhost` at the desk, where Safari would drop it. A forwarded-proto
header from any other address is ignored. `MARBLE_DRIVE_SECURE_COOKIE=1` still
means always. Over https the cookie is named `__Host-marble_drive`, with
`Path=/` and no `Domain`, so another site under the same domain can't plant
one; at the desk, over plain http, it is `marble_drive`.

Every change the host is asked for has to come from its own pages: `Origin`,
or with no `Origin` then `Sec-Fetch-Site`, has to name the host the browser
asked for (`X-Forwarded-Host`, else `Host`). A proxy in front has to pass the
browser's host name on in one of those two. A script with the secret as a
bearer, and curl with neither header, are not asked.

The tailnet identity headers Serve adds (`Tailscale-User-Login`) are not used
for sign-in: anything else running on this machine can send them to loopback.

## HTTPS

Terminate in front. Anything will do — Caddy is two lines:

```
drive.example.com {
  reverse_proxy drive:4400
}
```

Set `MARBLE_DRIVE_SECURE_COOKIE=1` (the default when `NODE_ENV=production`) so
the cookie is HTTPS-only. Make sure the proxy does not buffer
`text/event-stream`; the host sends `X-Accel-Buffering: no` for nginx, and
sends a comment frame every 25 seconds so an idle-timeout proxy does not close
a stream a tab is still using.

## Backups

The documents *and* `.marble/history/`. The history is the only undo that
outlives a tab, and it is the thing nobody thinks to copy.

```
MARBLE_DRIVE_BACKUP_DIR=/backups        a bind mount, a share, or a synced path
MARBLE_DRIVE_BACKUP_MINUTES=60
MARBLE_DRIVE_BACKUP_KEEP=24
```

or, for object storage proper:

```
MARBLE_DRIVE_BACKUP_CMD=aws s3 sync "$MARBLE_DRIVE_ROOT" s3://my-bucket/drive
```

Deliberately *your* command. This host has no business holding cloud
credentials or choosing an SDK. `MARBLE_DRIVE_ROOT` and `MARBLE_DRIVE_STAMP` are
in its environment.

`marble-drive backup` runs one now. A failed scheduled backup logs and does not
take the host down.

## Restoring

A backup is a copy of the drive root. Stop the host, put it back, start the
host. There is no import step, because there was no export step.

## On a Fly Sprite

The full guide to the sprites (who runs where, shipping, provisioning,
recovery, troubleshooting) is [`HOSTING.md`](HOSTING.md), and the reasoning is
[`HOSTING-DECISIONS.md`](HOSTING-DECISIONS.md). In short:

One sprite per person, each running this host as it runs on a laptop
(docs/superpowers/specs/2026-09-23-marble-drive-on-a-sprite-design.md). From
this checkout:

```
tools/sprite-deploy.sh <sprite> --org <org>            # a pushed commit, from GitHub + npm
tools/sprite-deploy.sh <sprite> --org <org> --local    # this Mac's working copies
tools/sprite-deploy.sh <sprite> --org <org> --rollback # the release before
```

- **Sources.** By default the sprite fetches `marble-drive` at `--ref`
  (default `origin/main`, which must be pushed) from GitHub and installs
  `@bdhmin/marble@<version>` from npm, so it holds no credentials. `--local`
  packs this Mac's working copies instead, for trying unreleased changes.
- **Claude Code is pinned per release** (`--claude`, default the version on
  this Mac): the host passes flags a given CLI must know. The release runs
  Claude Code's own installer, because npm on a sprite blocks install scripts.
- **Releases** live side by side in `~/app/releases/`, `~/app/current` points
  at the live one, and the last three are kept. A release that does not answer
  `/health` on a throwaway drive never goes live; one whose service does not
  come up is switched back.
- **The service** is `marble-drive` (`sprite-env services`), port 4400, drive
  at `/drive`, recreated on every switch so its settings are always the
  script's. Logs: `/.sprite/logs/services/marble-drive.log`.
- **Staying awake.** A sprite pauses about 30 seconds after its last
  connection. While an agent turn or a stem split runs, the host holds a Sprites
  task (`server/keep-awake.js`), so a turn outlives its tab.
- **Checkpoints.** Every deploy checkpoints first and prints how to restore.
- **A sprite per tester.** `tools/sprite-provision.sh <person> [--agent
  api|subscription] [--key-file <file>]` makes `t-<person>`: a passphrase and
  its own settings in `~/.config/marble-drive/sprite.env` on the sprite (kept
  across deploys, like saved API keys in `~/.config/marble-drive/agent-keys`),
  a deploy, a public URL behind the passphrase, and a note to send. The roster
  is `~/.config/marble-drive/testers.json` on the Mac. `--remove <person>`
  destroys it after a typed confirmation. `tools/sprite-deploy.sh --all`
  updates every user's sprite: those labelled `marble-tester` (every user so
  far, the owner's own drive included) or `marble-user` (the label they will
  all move to); `--all --list` shows which. The owner's test bed, labelled
  `marble-owner`, is deployed by name only. A tester's Drive and Agents pages are theirs once made:
  a deploy updates the host, the shared page code and starters, never those.
- **Signing in.** Every sprite has a Marble passphrase (`MARBLE_DRIVE_SECRET`
  in its `sprite.env`): a drive with none answers agent routes only when asked
  for as `localhost`, which a sprite's URL never is. The owner's own sprite keeps
  its URL private to the org as well ("sprite" auth), so it has both.
  Agents need a `claude login` in `sprite console` or an API key in Agents
  settings; a sprite made for someone else never carries anyone's login.
- **The workshop.** `tools/sprite-workshop.sh <sprite>` makes the owner's
  sprite the workshop: checkouts of `marble-drive` and `marble` in
  `/home/sprite/src`, the agent projects "Marble Drive" and "Marble", and
  commits as the owner. GitHub, npm and Sprites are signed in there with
  `gh auth login`, `npm login` and `sprite login`.

## Everything else

| | |
|---|---|
| `MARBLE_DRIVE_ROOT` | where the documents and the one `.marble/` live |
| `PORT`, `HOST` | asking for a port by name means that port; not asking means the host will step to the next free one. `HOST` defaults to `127.0.0.1`; the image sets `0.0.0.0` |
| `MARBLE_DRIVE_HOME` | the document `/` lands on. Default `drive` |
| `MARBLE_DRIVE_MAX_BODY` | 16 MB. An ops batch, or a document |
| `MARBLE_DRIVE_MAX_BLOB` | 64 MB |
| `ANTHROPIC_API_KEY` | the intent layer. Direct manipulation works without one |

## What is not here

No wildcard origin and no per-document isolation, which means **every document
in a drive shares an origin with every other and with the host**. At G0 that is
survivable because a drive has one owner and every document in it is theirs. The
moment somebody else's document can land in your drive it is not, and that is
`k-orig` — the first card of G2, and a precondition rather than a feature.
