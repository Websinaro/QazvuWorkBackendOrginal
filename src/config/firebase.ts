import { existsSync, readFileSync } from "fs";
import path from "path";

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getMessaging as messagingFor, type Messaging } from "firebase-admin/messaging";

// FIREBASE_SERVICE_ACCOUNT (JSON or base64) or firebase-service-account.json.
const load = (): Messaging | null => {
    const inline = process.env.FIREBASE_SERVICE_ACCOUNT;
    const file = path.resolve(process.cwd(), "firebase-service-account.json");
    const raw = inline
        ? (inline.trim().startsWith("{") ? inline : Buffer.from(inline, "base64").toString("utf8"))
        : existsSync(file) ? readFileSync(file, "utf8") : null;

    if (!raw) {
        console.warn("Push notifications are OFF: no Firebase service account.");
        return null;
    }

    const firebaseApp = getApps().length ? getApps()[0] : initializeApp({ credential: cert(JSON.parse(raw)) });
    return messagingFor(firebaseApp);
};

let messaging: Messaging | null | undefined;

export const getMessaging = (): Messaging | null => (messaging === undefined ? (messaging = load()) : messaging);
