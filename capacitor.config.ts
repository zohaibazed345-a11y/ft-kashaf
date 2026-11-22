import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ftinternational.kashaf',
  appName: 'FT Kashaf',
  webDir: 'out',
  server: {
    url: 'https://ft-kashaf-app.vercel.app/driver',
    cleartext: false,
    androidScheme: 'https',
    allowNavigation: ['ft-kashaf-app.vercel.app', '*.ft-kashaf-app.vercel.app'],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
