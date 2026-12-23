import admin from "firebase-admin";
import { env } from "../config/env.js";

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: env.firebaseProjectId,
      clientEmail: env.firebaseClientEmail,
      privateKey: env.firebasePrivateKey,
    }),
    databaseURL: env.firebaseDatabaseUrl,
  });
}

export const db = admin.database();
export const nowMs = () => Date.now();
