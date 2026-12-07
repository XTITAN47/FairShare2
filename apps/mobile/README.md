# FairShare for Android

The Android app is the web app (`apps/web`) running in a [Capacitor](https://capacitorjs.com) shell. The
native parts are small and live in `apps/web/src/native/android.ts`:

| What | How |
| --- | --- |
| Session | refresh token in the Android Keystore (`capacitor-secure-storage-plugin`), sent with `X-FairShare-Client: android` |
| Google sign-in | native account picker (`@capgo/capacitor-social-login`), ID token checked by `POST /auth/google` |
| Push | FCM token registered at `POST /notifications/devices`; the API sends through FCM HTTP v1 |
| Invite links | `fairshare://join/…` and verified `https://<host>/join/…` app links |
| UPI | `upi://pay` handed to the installed UPI app |
| Back button | closes a sheet, then goes back, then exits |

## Build

Needs Node 24, JDK 21 and the Android SDK (Android Studio installs both).

```bash
# from the repo root
VITE_APP_VERSION=2.0.0 VITE_API_URL=https://api.example.com/api/v1 VITE_GOOGLE_CLIENT_ID=<web client id> npm run sync -w @fairshare/mobile
npm run open -w @fairshare/mobile      # Android Studio, run on a device
```

CI (`.github/workflows/android.yml`) builds a signed release APK/AAB when these secrets exist:
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`,
`GOOGLE_SERVICES_JSON` (Firebase, for push), plus the variables `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID`, `APP_LINK_HOST`.
Without them it builds an unsigned debug APK.

## Server setup

- The WebView's origin is `https://localhost`, which the API already allows for native clients.
- Add the Android OAuth client id to `GOOGLE_CLIENT_IDS` (the ID token's audience is the *web* client id,
  which must already be there).
- For push, set `FCM_SERVICE_ACCOUNT` on the API to the Firebase service account JSON.
- For verified app links, serve `/.well-known/assetlinks.json` on `APP_LINK_HOST` with the signing key's SHA-256.

Icons and splash screens are generated from `assets/logo.png` with `npx capacitor-assets generate --android`.
