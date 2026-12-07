import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
    appId: 'app.fairshare',
    appName: 'FairShare',
    // The same build as the website; VITE_API_URL must point at the hosted API.
    webDir: '../web/dist',
    android: {
        // Only the API is called over the network; everything else ships in the APK.
        allowMixedContent: false,
        backgroundColor: '#0b1210'
    },
    server: {
        androidScheme: 'https',
        hostname: 'app.fairshare.local'
    },
    plugins: {
        SplashScreen: { launchShowDuration: 600, backgroundColor: '#0b1210', showSpinner: false },
        PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
        SocialLogin: { providers: { google: true, facebook: false, apple: false, twitter: false } }
    }
};

export default config;
