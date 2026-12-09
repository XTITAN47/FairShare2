/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
    /** e.g. https://api.fairshare.app/api/v1 — defaults to http://localhost:4000/api/v1 */
    readonly VITE_API_URL?: string;
    /** Google OAuth web client id; the Google button is hidden when it is missing. */
    readonly VITE_GOOGLE_CLIENT_ID?: string;
    /** Live-updates host when VITE_API_URL is a same-site path like /api/v1 (WebSockets can't be proxied by Vercel). */
    readonly VITE_SOCKET_URL?: string;
    /** Public web address used in shared links (invite links). Defaults to the production site. */
    readonly VITE_PUBLIC_URL?: string;
    /** Native build version (x.y.z), compared with the API's MIN_APP_VERSION. */
    readonly VITE_APP_VERSION?: string;
}
