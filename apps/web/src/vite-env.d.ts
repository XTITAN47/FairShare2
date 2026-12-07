/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
    /** e.g. https://api.fairshare.app/api/v1 — defaults to http://localhost:4000/api/v1 */
    readonly VITE_API_URL?: string;
    /** Google OAuth web client id; the Google button is hidden when it is missing. */
    readonly VITE_GOOGLE_CLIENT_ID?: string;
}
