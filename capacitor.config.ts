import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mahaamritham.bms',
  appName: 'Maha Amritham',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#F8F3E9',
    allowMixedContent: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      backgroundColor: '#174D38',
      style: 'DARK',
    },
  },
};

export default config;
