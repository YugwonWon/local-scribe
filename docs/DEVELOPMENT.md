# Development

How to run, test, package and release LocalScribe. Code comments and commit messages are mostly in Korean.

## What you need

- A Mac with Apple silicon, macOS 26 and Xcode 26
- Node.js 22 (see `.nvmrc`) and pnpm 10.26 (`corepack enable`)
- [uv](https://docs.astral.sh/uv/) for the Python worker
- Docker, only for the API and worker tests
- A free [Hugging Face](https://huggingface.co) account, only for the first build. The speaker separation model ships inside the app, and its authors ask you to accept their terms before you download it:
  1. Accept the terms on the [model page](https://huggingface.co/pyannote/speaker-diarization-community-1).
  2. Run `uv run --directory be/worker --extra models hf auth login`, or set `HF_TOKEN`.

  The people who use the app don't need an account.

## Layout

| Folder | What it is |
|---|---|
| `desktop/` | The Electron app. Starts and stops everything else, and holds the build scripts. |
| `fe/` | The screens (React, Vite, Tailwind CSS) |
| `be/` | The local API (NestJS, PostgreSQL) |
| `be/worker/` | The Python worker: speaker separation, transcription, speaker identification, summaries, search |
| `packages/` | Code shared by the parts above |
| `cli/` | The `localscribe` command and MCP server |
| `share/` | An optional server for share links. The app is built with sharing turned off. |

The app starts a PostgreSQL server, the API and the worker on this Mac, and the screens talk to the API. A recording becomes a job in the database, the worker picks it up, and each step stores its result. That is why a meeting continues after the app was closed in the middle.

## Run the app

```sh
pnpm install
pnpm desktop:dev
```

The first run downloads and builds PostgreSQL, FFmpeg, Python and the summary engine into `desktop/.cache` and `desktop/build`. Later runs reuse them.

A development run uses the same data folder as the installed app. To keep them apart, give it its own folder:

```sh
pnpm --filter localscribe-desktop exec electron . --user-data-dir="$HOME/localscribe-dev"
```

## Test

```sh
pnpm check                      # types and lint
pnpm fe:test
pnpm desktop test

# these two start PostgreSQL in Docker
docker build -t localscribe/postgres-bigm:pg16 be/docker/postgres-bigm
pnpm be:test
pnpm worker:sync:test && pnpm worker:test
```

`pnpm test` runs all of the Node.js suites. GitHub Actions runs the same checks on pull requests.

## Text on screen

The source text is Korean and is wrapped in `tr("…")`. The English text is in `fe/src/shared/i18n/en.ts` for the screens and `desktop/src/i18n/en.ts` for menus, dialogs and the small windows. A test fails when a sentence has no English counterpart.

## Make the app

```sh
pnpm desktop:build    # desktop/out/mac-arm64/LocalScribe.app
pnpm dmg              # also desktop/out/release/LocalScribe.dmg
```

`pnpm dmg` needs a clean working tree, because the app remembers the commit it was made from. The app uses that to notice an update and copy your data before changing it.

### Signing

macOS ties microphone and system audio permissions to whoever signed the app. If a version is signed by someone else, people have to allow them again.

LocalScribe is signed with an Apple Developer ID certificate and notarized by Apple. `desktop/scripts/signing.json` holds the certificate's SHA-1 fingerprint, the team ID and the name of the notarytool profile. None of these are secret. The key itself is in `.tools/signing/developer-id.pem`, which is not in the repository. Keep a copy somewhere safe.

The certificate is valid until January 2028. Versions signed before then keep working. For new ones, repeat steps 1 to 3 below and change the fingerprint. The permissions stay, because the team is the same.

To set this up with your own Apple Developer account:

1. Make a key and a certificate request.

   ```sh
   openssl req -new -newkey rsa:2048 -nodes -subj "/CN=LocalScribe" \
     -keyout .tools/signing/developer-id.key -out LocalScribe.certSigningRequest
   ```

2. At [developer.apple.com](https://developer.apple.com/account/resources/certificates/add), add a **Developer ID Application** certificate with that request and download it.
3. Put the key and the certificate in one file, and add [Apple's intermediate certificate](https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer) to your login keychain.

   ```sh
   (cat .tools/signing/developer-id.key
    openssl x509 -inform der -in developerID_application.cer) > .tools/signing/developer-id.pem
   security add-certificates DeveloperIDG2CA.cer
   ```

4. Give notarytool a login. In App Store Connect, under **Users and Access › Integrations**, make a team key with the **Developer** role. Put the `.p8` file in `.tools/signing` with a `notary.json` next to it:

   ```json
   { "key": "AuthKey_ABCDE12345.p8", "keyId": "ABCDE12345", "issuer": "00000000-0000-0000-0000-000000000000" }
   ```

   Without `notary.json`, the build uses the keychain profile named in `signing.json` (`xcrun notarytool store-credentials localscribe`). macOS can't read that one while the screen is locked.

A certificate in your login keychain works too. In a fork, change the app ID in `desktop/electron-builder.yml` as well.

Without an Apple account, run `node desktop/scripts/make-signing-key.mjs` once. It makes a key of your own and writes it to `signing.json`. Use the same key for every version. People who download that app have to click **Open Anyway** in System Settings once per version.

## Release

1. Change `version` in `desktop/package.json` and add a section with the same number to `CHANGELOG.md`. That section becomes the release notes.
2. Commit, run `pnpm dmg` and try the dmg.
3. Push the commit.
4. Run `pnpm release`. It checks everything and shows what it would upload.
5. Run `pnpm release --publish`. It creates the tag and the GitHub release.

The file is always called `LocalScribe.dmg`, so the download link in the README keeps pointing to the newest version. Installed apps find the new release by themselves.

## Where the app keeps things

Everything is in `~/Library/Application Support/LocalScribe`:

| Item | Contents |
|---|---|
| `data/` | The database and the recordings |
| `models/` | Downloaded models |
| `snapshots/`, `backups/` | Copies made before updates. [RESTORE.md](RESTORE.md) explains how to use them by hand. |
| `logs/` | One log per service |
| `config.json` | Settings for debugging |

## Icons and pictures

- `desktop/build-resources/icon.svg` and `fe/public/favicon.svg` are the originals of the icon. Run `bash desktop/scripts/build-icon.sh` after changing them.
- `desktop/build-resources/dmg-background.html` is the picture in the dmg window. Run `bash desktop/scripts/build-dmg-background.sh` after changing it.
- The people, voices and meetings in the README pictures are made up.
