# Android release signing

The debug APK is unsigned for Play and is only for local install testing.

Release builds never fall back to the debug keystore. `assembleRelease` / `bundleRelease` read signing material from environment variables or untracked Gradle property files.

## Direct APK (`/download`)

Set either `android/direct-keystore.properties`:

```
storeFile=/absolute/path/to/echo-direct.jks
storePassword=...
keyAlias=...
keyPassword=...
```

or:

```
ECHO_DIRECT_KEYSTORE_PATH
ECHO_DIRECT_KEYSTORE_PASSWORD
ECHO_DIRECT_KEY_ALIAS
ECHO_DIRECT_KEY_PASSWORD
```

Then:

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleDirectRelease
# APK: app/build/outputs/apk/direct/release/app-direct-release.apk
```

## Play Store AAB

Set either `android/play-keystore.properties` with the same keys, or:

```
ECHO_PLAY_KEYSTORE_PATH
ECHO_PLAY_KEYSTORE_PASSWORD
ECHO_PLAY_KEY_ALIAS
ECHO_PLAY_KEY_PASSWORD
```

Then:

```bash
npm run build
npx cap sync android
cd android
./gradlew bundlePlayRelease
# AAB: app/build/outputs/bundle/playRelease/app-play-release.aab
```

Do not commit keystores, `*.jks`, or the `*-keystore.properties` files. Application id stays `shop.echoscribe.app`.
