import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { PushNotifications } from '@capacitor/push-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import { toast } from 'sonner';
import { api, onSessionChange, post } from '../lib/api';
import { beforeSignOut, refreshStore } from '../lib/platform';
import { pathFromLink, type AppRouter } from './index';

const KEY = 'refresh-token';
let pushToken: string | null = null;

export function start(router: AppRouter) {
    // The refresh token lives in the Android Keystore, not in the WebView's storage.
    refreshStore.use({
        async get() {
            try {
                return (await SecureStoragePlugin.get({ key: KEY })).value;
            } catch {
                return null; // not set yet
            }
        },
        async set(token) {
            if (token) await SecureStoragePlugin.set({ key: KEY, value: token });
            else await SecureStoragePlugin.remove({ key: KEY }).catch(() => undefined);
        }
    });

    syncStatusBar();
    new MutationObserver(syncStatusBar).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    // Invite and reset links open the app (see the intent filters in apps/mobile).
    void App.addListener('appUrlOpen', ({ url }) => {
        const path = pathFromLink(url);
        if (path) void router.navigate(path);
    });

    // Hardware back: close an open sheet first, then go back, then leave the app.
    void App.addListener('backButton', ({ canGoBack }) => {
        if (document.querySelector('[role="dialog"]')) {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        } else if (canGoBack && window.location.pathname !== '/') {
            window.history.back();
        } else {
            void App.exitApp();
        }
    });

    // Register for push once signed in; forget the device on sign-out (while still authorised).
    onSessionChange((user) => {
        if (user && !pushToken) void registerPush();
    });
    beforeSignOut.add(async () => {
        if (!pushToken) return;
        const token = pushToken;
        pushToken = null;
        await api('/notifications/devices', { method: 'DELETE', body: { token } }).catch(() => undefined);
        await PushNotifications.unregister().catch(() => undefined);
    });

    void PushNotifications.addListener('registration', ({ value }) => {
        pushToken = value;
        void post('/notifications/devices', { platform: 'android', token: value }).catch(() => undefined);
    });
    void PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
        const groupId = (notification.data as Record<string, string> | undefined)?.groupId;
        void router.navigate(groupId ? `/groups/${groupId}` : '/activity');
    });
}

async function registerPush() {
    try {
        let perm = await PushNotifications.checkPermissions();
        if (perm.receive === 'prompt') perm = await PushNotifications.requestPermissions();
        if (perm.receive !== 'granted') return;
        await PushNotifications.createChannel({ id: 'activity', name: 'Group activity', description: 'Expenses, payments and invites', importance: 4 });
        await PushNotifications.register();
    } catch {
        // No Google Play services (or no google-services.json in a dev build): in-app notifications still work.
    }
}

function syncStatusBar() {
    const dark = document.documentElement.classList.contains('dark');
    void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => undefined);
    void StatusBar.setBackgroundColor({ color: dark ? '#0b1210' : '#ffffff' }).catch(() => undefined);
}

/** Opens a upi:// link in the user's UPI app (GPay, PhonePe, Paytm…). */
export async function openUpi(url: string) {
    const { completed } = await AppLauncher.openUrl({ url }).catch(() => ({ completed: false }));
    if (!completed) toast.error('No UPI app found on this phone');
}

/** Native Google account picker; returns an ID token for /auth/google. */
export async function googleIdToken(webClientId: string): Promise<string | null> {
    const { SocialLogin } = await import('@capgo/capacitor-social-login');
    await SocialLogin.initialize({ google: { webClientId, mode: 'online' } });
    // No custom scopes: email and profile are the defaults, and extra ones need a modified MainActivity.
    const res = await SocialLogin.login({ provider: 'google', options: {} });
    return 'idToken' in res.result ? res.result.idToken : null;
}
