import type { CapacitorConfig } from '@capacitor/cli';

const lanDevelopment = process.env.VITE_API_BASE_URL?.startsWith('http://') ?? false;

const config: CapacitorConfig = {
  appId: 'de.friendspyramid.app',
  appName: 'Friends Pyramid',
  webDir: 'dist',
  android: { allowMixedContent: lanDevelopment },
  server: { cleartext: lanDevelopment }
};

export default config;
