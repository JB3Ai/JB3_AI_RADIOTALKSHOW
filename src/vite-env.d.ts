/// <reference types="vite/client" />

declare module "virtual:firebase-config" {
  export interface FirebaseAppletConfig {
    projectId: string;
    appId: string;
    apiKey: string;
    authDomain: string;
    firestoreDatabaseId?: string;
    storageBucket?: string;
    messagingSenderId?: string;
    measurementId?: string;
    oAuthClientId?: string;
    recaptchaSiteKey?: string;
  }

  const firebaseConfig: FirebaseAppletConfig;
  export default firebaseConfig;
}
