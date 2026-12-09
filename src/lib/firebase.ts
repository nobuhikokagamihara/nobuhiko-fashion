import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const BOOTSTRAPPED_ADMIN_EMAIL = 'nobuhikokagamihara@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

/**
 * Sanitizes Firestore errors so user PII/auth metadata (email, uid, providerData)
 * is never leaked in console logs or thrown Error messages.
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const safeCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : 'firestore_operation_failed';

  const sanitizedPath = path ? path.replace(/\/[a-zA-Z0-9_-]{16,}/g, '/[redacted]') : null;
  if (import.meta.env.DEV) {
    console.warn(`Firestore ${operationType} failed (${safeCode}) at ${sanitizedPath || 'unknown'}`);
  }
  throw new Error(`Permintaan data tidak dapat diproses (${safeCode}).`);
}
