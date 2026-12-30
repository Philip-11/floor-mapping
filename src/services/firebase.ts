import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import rawFirebaseConfig from '../../firebase-applet-config.json';

interface FirebaseConfigShape {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const firebaseConfig = (rawFirebaseConfig || {}) as FirebaseConfigShape;

const REQUIRED_KEYS: (keyof FirebaseConfigShape)[] = [
  'projectId',
  'appId',
  'apiKey',
  'authDomain',
  'firestoreDatabaseId',
];

function isMissingOrPlaceholder(val: unknown): boolean {
  if (typeof val !== 'string') return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  return /^(remixed-project-id|MY_|YOUR_|TODO)/i.test(trimmed);
}

const missingConfigKeys = REQUIRED_KEYS.filter((k) => isMissingOrPlaceholder(firebaseConfig[k]));

export const firebaseConfigError: string | null =
  missingConfigKeys.length > 0
    ? `Missing or placeholder Firebase configuration: ${missingConfigKeys.join(', ')}. Check firebase-applet-config.json or reconnect your AI Studio Firebase project.`
    : null;

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let initError: string | null = null;

if (!firebaseConfigError) {
  try {
    appInstance = initializeApp({
      projectId: firebaseConfig.projectId,
      appId: firebaseConfig.appId,
      apiKey: firebaseConfig.apiKey,
      authDomain: firebaseConfig.authDomain,
      storageBucket: firebaseConfig.storageBucket,
      messagingSenderId: firebaseConfig.messagingSenderId,
    });
    dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId!);
    authInstance = getAuth(appInstance);
  } catch (err) {
    initError =
      err instanceof Error ? err.message : 'Failed to initialize Firebase services.';
  }
}

export const firebaseStartupError: string | null = firebaseConfigError || initError;
export const db: Firestore | null = dbInstance;
export const auth: Auth | null = authInstance;

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface ParsedCloudError {
  kind: 'config' | 'permission' | 'unverified' | 'quota' | 'offline' | 'unknown';
  title: string;
  message: string;
  detail?: string;
}

export function parseCloudError(error: unknown): ParsedCloudError {
  const raw = error instanceof Error ? error.message : String(error);

  let info: Partial<FirestoreErrorInfo> | null = null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'error' in parsed) {
      info = parsed as Partial<FirestoreErrorInfo>;
    }
  } catch {
    // Plain error string
  }

  const inner = info?.error || raw;
  const lower = inner.toLowerCase();
  const contextDetail =
    info?.operationType || info?.path
      ? `${info.operationType?.toUpperCase() || 'OP'} ${info.path || ''}`.trim()
      : undefined;

  if (lower.includes('missing or placeholder firebase configuration')) {
    return {
      kind: 'config',
      title: 'Firebase configuration missing',
      message: inner,
    };
  }

  if (lower.includes('email_verified') || lower.includes('email is not verified')) {
    return {
      kind: 'unverified',
      title: 'Google account email not verified',
      message:
        'Firestore security rules require a verified email address to save changes. Sign in with a verified Google account.',
      detail: contextDetail,
    };
  }

  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('insufficient permissions')
  ) {
    return {
      kind: 'permission',
      title: 'Firestore access denied',
      message:
        'Cloud Firestore security rules blocked this request. Verify your signed-in account has a verified email and that Firestore rules are deployed.',
      detail: contextDetail ? `${contextDetail} — ${inner}` : inner,
    };
  }

  if (lower.includes('quota exceeded')) {
    const projectId = firebaseConfig.projectId || '';
    const dbId = firebaseConfig.firestoreDatabaseId || '';
    const upgradeHint =
      projectId && dbId
        ? ` Quota resets daily at midnight Pacific (project: ${projectId}).`
        : ' Quota resets daily at midnight Pacific.';
    return {
      kind: 'quota',
      title: 'Firestore quota reached',
      message: `Cloud Firestore daily quota has been exceeded.${upgradeHint}`,
      detail: contextDetail,
    };
  }

  if (lower.includes('the client is offline') || lower.includes('unavailable')) {
    return {
      kind: 'offline',
      title: 'Unable to reach Cloud Firestore',
      message:
        'Could not connect to Cloud Firestore. Check your network connection and Firebase configuration.',
      detail: contextDetail,
    };
  }

  return {
    kind: 'unknown',
    title: 'Cloud sync error',
    message: inner || 'An unexpected Firestore error occurred.',
    detail: contextDetail,
  };
}

let connectionTested = false;

export async function testConnection(): Promise<{ ok: boolean; error?: string }> {
  if (firebaseStartupError || !db) {
    return {
      ok: false,
      error: firebaseStartupError || 'Cloud Firestore is not initialized.',
    };
  }
  if (connectionTested) return { ok: true };
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      return {
        ok: false,
        error: 'Cloud Firestore is offline or unreachable. Check your Firebase configuration and network.',
      };
    }
    // Permission denied is expected on the denied test/connection path and confirms reachability
    return { ok: true };
  }
}

export async function signInWithGoogle(): Promise<User> {
  if (!auth) {
    throw new Error(
      firebaseStartupError || 'Firebase Authentication is not configured.'
    );
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}
