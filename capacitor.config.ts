import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.chronorush.game',
  appName: 'Chrono Rush',
  webDir: 'dist',
  backgroundColor: '#0b0b1a',
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: '#0b0b1a',
      showSpinner: false,
    },
  },
};

export default config;
