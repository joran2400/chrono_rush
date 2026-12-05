import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.chronorush.game',
  appName: 'Chrono Rush',
  webDir: 'dist',
  backgroundColor: '#0f1226',
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: '#0f1226',
      showSpinner: false,
    },
  },
};

export default config;
