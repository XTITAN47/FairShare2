# FairShare for Windows

The Windows app is the web app (`apps/web`) in a [Tauri 2](https://tauri.app) shell: a ~10 MB installer
using the WebView2 runtime that ships with Windows 10/11.

- The refresh token is kept in Windows Credential Manager (`keyring` crate), exposed to the page as the
  `secret_get` / `secret_set` / `secret_delete` commands, and the API is told the client is `windows`.
- `fairshare://join/<token>` invite links open the app (single instance: a second launch focuses the window).
- Google sign-in is not offered here because Google blocks it inside embedded browsers; email and phone work.

## Build

Needs Node 24, Rust (stable, `x86_64-pc-windows-msvc`) and the Visual Studio C++ build tools.

```bash
# from the repo root
npm run dev -w @fairshare/desktop                         # window on top of the Vite dev server
VITE_API_URL=https://api.example.com/api/v1 npm run build -w @fairshare/desktop
# installers: apps/desktop/src-tauri/target/release/bundle/{nsis,msi}/
```

CI (`.github/workflows/windows.yml`) builds both installers on every tag and uploads them to the release.

## Server setup

The WebView origin on Windows is `http://tauri.localhost`, which the API already allows for native clients.

Icons are generated from `apps/desktop/assets/logo.png` with `npm run icons -w @fairshare/desktop`.
