import { initializeApp } from 'firebase/app';
import { FacebookAuthProvider, getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const facebookProvider = new FacebookAuthProvider();
facebookProvider.addScope('public_profile');
facebookProvider.addScope('email');

export const VALID_ARMY_ORDERS = [
  'patrol',
  'drill',
  'hold',
  'charge',
  'surge',
  'nanjing',
] as const;
export type ValidArmyOrder = (typeof VALID_ARMY_ORDERS)[number];

export const UID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const DISPLAY_NAME_MAX_LEN = 80;
export const PHOTO_URL_MAX_LEN = 500;

export function sanitizeDisplayName(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim().slice(0, DISPLAY_NAME_MAX_LEN);
  return trimmed.length > 0 ? trimmed : '前線指揮官';
}

export function sanitizePhotoUrl(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim().slice(0, PHOTO_URL_MAX_LEN);
  if (!trimmed || !trimmed.startsWith('https://')) return '';
  return trimmed;
}

export function clampStatInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

export function sanitizeArmyOrder(raw: string): ValidArmyOrder {
  return (VALID_ARMY_ORDERS as readonly string[]).includes(raw)
    ? (raw as ValidArmyOrder)
    : 'patrol';
}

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
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
