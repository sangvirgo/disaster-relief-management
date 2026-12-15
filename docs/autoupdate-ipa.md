# Reliva iOS automatic updates after a push to main

Implementation handoff for the next agent. This document alone does not enable updates.

Keep the manual [IPA build](../.github/workflows/build-ios-ipa.yml). Add Expo Update (EAS Update) for compatible JavaScript, TypeScript and asset changes under `mobile/`. A push publishes a bundle. The iPhone downloads it on a cold start and normally uses it on the following cold start. Never force a reload during an SOS or an active mission.

## 1. Confirm access and budget — project owner and repository admin

- The friend needs an Expo account with project access. An Apple ID only handles signing. Use the friend's machine for interactive Expo login. Other developers can push without logging in to Expo.
- Use the [Expo Free plan](https://expo.dev/pricing) and existing GitHub Actions allowance. Check remaining usage before rollout, including macOS runner minutes. Keep paid upgrades off. [Expo Update works without Expo Build](https://docs.expo.dev/eas-update/standalone-service/).
- Agree who owns the project and who can rotate its publishing token. The owner enters credentials directly. Never send passwords, tokens or Apple credentials through chat.

## 2. Link the app — agent on the Expo owner's machine

Read the root and mobile agent instructions. Check the installed Expo SDK (currently 58), [SDK updates reference](https://docs.expo.dev/versions/v58.0.0/sdk/updates/) and [setup guide](https://docs.expo.dev/eas-update/getting-started/). Run from the repository root, then stay in `mobile/`.

```sh
cd mobile
npm ci
npx eas-cli@latest login
npx eas-cli@latest whoami
npx expo install expo-updates
npx eas-cli@latest init
npx eas-cli@latest project:info
npx eas-cli@latest update:configure
```

Link the existing project if available. For a known UUID use `init --id <UUID>` instead of interactive init. Otherwise create `disaster-relief-mobile` under the agreed owner. Confirm the owner and UUID before proceeding. If dynamic config prevents automatic edits, apply the values manually in step 3 and rerun the project check.

## 3. Configure the release binary — agent

Merge these fields into the existing `expo` object in [app.json](../mobile/app.json). Replace both placeholders with real project values. Preserve the bundle ID, slug, version, plugins, Vietnamese permissions and [Google sign-in config](../mobile/app.config.js). Keep the lockfile in sync.

```json
{
  "owner": "<EXPO_OWNER>",
  "extra": { "eas": { "projectId": "<UUID>" } },
  "runtimeVersion": { "policy": "appVersion" },
  "updates": {
    "url": "https://u.expo.dev/<UUID>",
    "requestHeaders": { "expo-channel-name": "production" },
    "checkAutomatically": "ON_LOAD",
    "fallbackToCacheTimeout": 0
  }
}
```

The existing workflow runs Expo prebuild and Xcode directly. It needs the channel header in app config. Check `npx eas-cli@latest channel:view production`. If absent, run `npx eas-cli@latest channel:create production` and verify it points to the production branch. Inspect `npx expo config --type public` for the effective settings.

With the [appVersion policy](https://docs.expo.dev/eas-update/runtime-versions/), keep `expo.version` unchanged for compatible updates. For an SDK upgrade, native module or plugin change, iOS permission, icon or URL scheme change, bump `expo.version` before publishing and repeat step 6. Never send incompatible code to the old runtime. Review native changes before merging to main.

## 4. Set up publishing credentials and API settings — owners

1. In Expo project settings, open Environment variables. In `production`, set the plain text variable `EXPO_PUBLIC_API_BASE_URL` to `https://<APP_HOSTNAME>/api/v1`. Substitute the actual hostname from GitHub Actions variables. Do not paste the placeholder. Match any configured public Google client IDs in both build and update environments.
2. SDK 58 requires [an explicit update environment](https://docs.expo.dev/eas/environment-variables/usage/). Verify the Expo value matches the IPA build before publishing. A local .env file alone is insufficient. Anything prefixed with `EXPO_PUBLIC_` is readable in the app.
3. The Expo owner creates a dedicated access token in Expo account settings under Access tokens. A trusted admin stores it in GitHub → repository Settings → Secrets and variables → Actions → New repository secret → `EXPO_TOKEN`. Never commit or print it. Revoke it when access changes.

## 5. Automate publication — agent

Create `.github/workflows/mobile-ota-update.yml`. Keep the existing IPA workflow manual. Start with manual dispatch on main for the first test, then enable the push trigger after step 6. Example final workflow follows. Replace the CLI version variable with a tested version by setting repository variable `EAS_CLI_VERSION` to the exact numeric version from `npx eas-cli@latest --version`.

```yaml
name: mobile-ota-update
on:
  workflow_dispatch:
  push:
    branches: [main]
    paths: ['mobile/**']
permissions:
  contents: read
concurrency:
  group: reliva-ios-production
  cancel-in-progress: false
jobs:
  publish:
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: mobile
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: '24'
          cache: npm
          cache-dependency-path: mobile/package-lock.json
      - run: npm ci
      - run: npm run lint
      - run: npx tsc --noEmit
      - name: Publish compatible iOS update
        env:
          EXPO_TOKEN: ${{ secrets.EXPO_TOKEN }}
          EAS_VERSION: ${{ vars.EAS_CLI_VERSION }}
        run: |
          test -n "$EXPO_TOKEN" && test -n "$EAS_VERSION" || exit 1
          npx --yes "eas-cli@$EAS_VERSION" update --platform ios \
            --channel production --environment production \
            --message "$GITHUB_SHA" --non-interactive
```

Run the install, lint and type checks locally first. Resolve failures before enabling publication. Restrict writes to main and review workflow edits because this job can ship code to installed devices. Do not publish from pull requests. Keep Android outside this publishing job.

## 6. Install the first OTA-capable IPA — agent and iPhone owner

1. Merge the configuration, dependency, lockfile and manual workflow changes. In GitHub Actions run `build-ios-ipa` on main. Check the generated iOS Expo.plist for the update URL, runtime and channel before packaging. Keep embedded assets enabled.
2. Download artifact `Reliva-unsigned-ipa` before its seven-day retention expires. Extract `Reliva-unsigned.ipa`. Sign and install with Sideloadly using the usual Apple ID and app identifier. The previously installed binary lacks the updater.
3. Launch the release app on a physical iPhone. Verify startup, login and the intended API host. Enable Sideloadly Auto Refresh if desired. [Free Apple ID signing expires after seven days](https://sideloadly.io/). Its renewal requires Sideloadly to reach the phone. OTA cannot renew signing.

## 7. Prove the update and recover from failures — agent and tester

1. Run the OTA workflow manually on main. In Expo verify iOS, project, production channel, matching runtime and commit SHA. Enable the push trigger.
2. Push a harmless visible Vietnamese text change under `mobile/src/` to main. Confirm only the OTA workflow publishes the mobile update. Cold-launch online, allow the download to finish, fully close and reopen. Verify the new text without reinstalling. Restore the text in the next push and repeat.
3. Launch offline after a successful update. Check that the app opens from cache or embedded assets. Verify that an active SOS form stays intact during publication. Confirm a web-only push skips OTA.
4. If unchanged, check signing validity, workflow logs, project UUID, channel mapping, runtime, network and both cold starts. If the API fails, compare the production environment with step 4.
5. For a faulty bundle, pause automatic publication, use [Expo rollback or republish](https://docs.expo.dev/eas-update/rollbacks/) for the affected runtime, then verify on the phone. Correct main before resuming. A native defect requires a replacement IPA.

Report the commit, workflow run links, runtime, update group ID and device results. Mark any missing device test as pending. Exclude secrets and personal data.
