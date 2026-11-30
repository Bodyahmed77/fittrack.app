// ============================================================
// Server-side account deletion cleanup
// ============================================================
// Firebase Auth + Firestore deletion remains in App.jsx. This helper
// removes the user's Supabase-side data first, so the app never deletes
// the Firebase account while server-side entitlement/usage data remains.
// ============================================================

import { VERIFY_PURCHASE_ENDPOINT } from "./config";
import { collection, getDocs, limit, query, writeBatch } from "firebase/firestore";
import { auth, db } from "./firebase";

const DELETE_ACCOUNT_TIMEOUT_MS = 15000;

function deleteAccountEndpoint() {
  return (VERIFY_PURCHASE_ENDPOINT || "").replace(
    "/functions/v1/verify-purchase",
    "/functions/v1/delete-account",
  );
}

export async function deleteUserFirestoreNotifications(uid) {
  const targetUid = String(uid || "").trim();
  if (!targetUid) throw new Error("delete_account_uid_required");

  const user = auth.currentUser;
  if (!user || user.uid !== targetUid) {
    throw new Error("delete_account_user_mismatch");
  }

  const notificationsRef = collection(db, "users", targetUid, "notifications");
  let deleted = 0;

  // Firestore does not recursively delete subcollections when the parent
  // user document is removed. Delete in bounded batches while the user's
  // Firebase session and owner-scoped Firestore rules are still available.
  while (true) {
    const snapshot = await getDocs(query(notificationsRef, limit(400)));
    if (snapshot.empty) break;

    const batch = writeBatch(db);
    for (const notification of snapshot.docs) {
      batch.delete(notification.ref);
    }
    await batch.commit();
    deleted += snapshot.size;
  }

  return { deletedNotifications: deleted };
}

export async function deleteAccountServerData() {
  const endpoint = deleteAccountEndpoint();
  if (!endpoint) throw new Error("delete-account endpoint not configured");

  const user = auth.currentUser;
  if (!user) throw new Error("sign-in required");

  const idToken = await user.getIdToken(true);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELETE_ACCOUNT_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: "{}",
      signal: controller.signal,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || data?.ok !== true) {
      const err = new Error(data?.message || data?.error || `HTTP ${res.status}`);
      err.code = data?.error || "delete_account_failed";
      err.status = res.status;
      throw err;
    }

    return data;
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error("delete_account_timeout");
      timeoutError.code = "delete_account_timeout";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
