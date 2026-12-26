import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';

const VIRTUAL_FIREBASE_CONFIG_ID = 'virtual:firebase-config';
const RESOLVED_VIRTUAL_FIREBASE_CONFIG_ID = `\0${VIRTUAL_FIREBASE_CONFIG_ID}`;

function firebaseConfigPlugin(mode: string): Plugin {
  return {
    name: 'firebase-config-fallback',
    resolveId(id) {
      if (id === VIRTUAL_FIREBASE_CONFIG_ID) {
        return RESOLVED_VIRTUAL_FIREBASE_CONFIG_ID;
      }
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_FIREBASE_CONFIG_ID) {
        return null;
      }
      const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, 'utf-8');
        return `export default ${raw};`;
      }
      const env = loadEnv(mode, process.cwd(), 'VITE_');
      const fallbackConfig = {
        projectId: env.VITE_FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'ai-studio-applet-webapp-60c0a',
        appId: env.VITE_FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID || '918570541489:web:bb9761d124faa2c3235d90',
        apiKey: env.VITE_FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || 'AIzaSyBTF8GdIcJg_z67sXqX6iWrLDFdo5ySTSI',
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN || 'ai-studio-applet-webapp-60c0a.firebaseapp.com',
        firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || 'ai-studio-aitalkradio-413f554a-1665-4f9d-a6db-ecaf40db5c2e',
        storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET || 'ai-studio-applet-webapp-60c0a.firebasestorage.app',
        messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '918570541489',
        measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || process.env.VITE_FIREBASE_MEASUREMENT_ID || '',
        oAuthClientId: env.VITE_FIREBASE_OAUTH_CLIENT_ID || process.env.VITE_FIREBASE_OAUTH_CLIENT_ID || '918570541489-709uoitufias7vh24a7nigodm7s8vcfu.apps.googleusercontent.com',
      };
      return `export default ${JSON.stringify(fallbackConfig)};`;
    },
  };
}

export default defineConfig(({mode}) => {
  return {
    plugins: [react(), tailwindcss(), firebaseConfigPlugin(mode)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
