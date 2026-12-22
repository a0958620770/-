import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  clampStatInt,
  db,
  facebookProvider,
  googleProvider,
  handleFirestoreError,
  OperationType,
  sanitizeArmyOrder,
  sanitizeDisplayName,
  sanitizePhotoUrl,
  UID_PATTERN,
  ValidArmyOrder,
} from '../firebase';

export interface CommanderProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  bestEnemyKills: number;
  bestHospitalRescues: number;
  bestNanjingPct: number;
  lastOrder: ValidArmyOrder;
}

export interface BattleRecordInput {
  enemyKills: number;
  hospitalRescues: number;
  nanjingPct: number;
  lastOrder: string;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  emailVerified: boolean;
  profile: CommanderProfile | null;
  signingIn: boolean;
  signingInProvider: 'google' | 'facebook' | 'email' | null;
  savingRecord: boolean;
  authError: string | null;
  authNotice: string | null;
  clearAuthError: () => void;
  clearAuthNotice: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithFacebook: () => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<boolean>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  refreshEmailVerification: () => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  signOutUser: () => Promise<void>;
  saveCommanderRecord: (record: BattleRecordInput) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isSocialWriteEligible(u: User, verifiedOverride?: boolean): boolean {
  return (
    Boolean(verifiedOverride ?? u.emailVerified) ||
    u.providerData.some((p) => p.providerId === 'facebook.com')
  );
}

function mapEmailAuthError(error: unknown, fallback: string): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/email-already-in-use':
      return '此電子信箱已被註冊，請改用信箱登入或重設密碼';
    case 'auth/invalid-email':
      return '請輸入有效的電子信箱格式';
    case 'auth/weak-password':
      return '密碼強度不足，請至少輸入 6 位字元';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return '電子信箱或密碼不正確，請重新確認';
    case 'auth/too-many-requests':
      return '嘗試次數過多，請稍候幾分鐘後再試';
    case 'auth/operation-not-allowed':
      return '尚未在 Firebase Console 啟用「電子郵件/密碼」登入方式';
    default:
      return fallback;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [profile, setProfile] = useState<CommanderProfile | null>(null);
  const [signingInProvider, setSigningInProvider] = useState<
    'google' | 'facebook' | 'email' | null
  >(null);
  const [savingRecord, setSavingRecord] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const signingIn = signingInProvider !== null;

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
      setAuthReady(true);
      return;
    }
    try {
      const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
        setUser(firebaseUser);
        setEmailVerified(Boolean(firebaseUser?.emailVerified));
        setAuthReady(true);
        if (!firebaseUser) {
          setProfile(null);
        }
      });
      return () => unsubscribe();
    } catch {
      setAuthReady(true);
    }
  }, []);

  // Attach Firestore profile listener ONLY when auth is ready and user is signed in
  useEffect(() => {
    if (!authReady || !user || !UID_PATTERN.test(user.uid)) {
      return;
    }

    const userDocPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    let cancelled = false;

    const ensureInitialProfile = async () => {
      try {
        const snap = await getDoc(userRef);
        if (cancelled) return;
        const cleanName = sanitizeDisplayName(user.displayName || user.email?.split('@')[0]);
        const cleanPhoto = sanitizePhotoUrl(user.photoURL);
        const canWrite = isSocialWriteEligible(user, emailVerified);

        if (!snap.exists()) {
          if (canWrite) {
            await setDoc(userRef, {
              uid: user.uid,
              displayName: cleanName,
              photoURL: cleanPhoto,
              bestEnemyKills: 0,
              bestHospitalRescues: 0,
              bestNanjingPct: 0,
              lastOrder: 'patrol',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else if (canWrite) {
          const data = snap.data();
          if (data.displayName !== cleanName || data.photoURL !== cleanPhoto) {
            await updateDoc(userRef, {
              displayName: cleanName,
              photoURL: cleanPhoto,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (error) {
        if (!cancelled) {
          handleFirestoreError(error, OperationType.WRITE, userDocPath);
        }
      }
    };

    void ensureInitialProfile().catch((err) => {
      if (!cancelled) {
        setAuthError('同步雲端指揮官檔案失敗，請稍後再試');
        console.error(err);
      }
    });

    const unsubDoc = onSnapshot(
      userRef,
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        setProfile({
          uid: String(d.uid ?? user.uid),
          displayName: sanitizeDisplayName(
            typeof d.displayName === 'string'
              ? d.displayName
              : user.displayName || user.email?.split('@')[0],
          ),
          photoURL: sanitizePhotoUrl(typeof d.photoURL === 'string' ? d.photoURL : user.photoURL),
          bestEnemyKills: clampStatInt(Number(d.bestEnemyKills ?? 0), 0, 1000000),
          bestHospitalRescues: clampStatInt(Number(d.bestHospitalRescues ?? 0), 0, 1000000),
          bestNanjingPct: clampStatInt(Number(d.bestNanjingPct ?? 0), 0, 100),
          lastOrder: sanitizeArmyOrder(typeof d.lastOrder === 'string' ? d.lastOrder : 'patrol'),
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, userDocPath);
      },
    );

    return () => {
      cancelled = true;
      unsubDoc();
    };
  }, [authReady, user, emailVerified]);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthNotice(null);
    setSigningInProvider('google');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else if (code === 'auth/popup-blocked') {
        setAuthError('瀏覽器封鎖了 Google 登入視窗，請允許彈出式視窗後再試');
      } else if (code === 'auth/account-exists-with-different-credential') {
        setAuthError('此信箱已使用其他登入方式建立帳號，請改用原登入方式');
      } else {
        setAuthError('Google 登入失敗，請稍後再試');
      }
    } finally {
      setSigningInProvider(null);
    }
  }, []);

  const signInWithFacebook = useCallback(async () => {
    setAuthError(null);
    setAuthNotice(null);
    setSigningInProvider('facebook');
    try {
      await signInWithPopup(auth, facebookProvider);
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else if (code === 'auth/popup-blocked') {
        setAuthError('瀏覽器封鎖了 Facebook 登入視窗，請允許彈出式視窗後再試');
      } else if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/configuration-not-found'
      ) {
        setAuthError('尚未於 Firebase Console 啟用 Facebook 登入（需填入 Facebook App ID 與密鑰）');
      } else if (code === 'auth/account-exists-with-different-credential') {
        setAuthError('此信箱已使用 Google 帳號登入過，請先改用 Google 登入');
      } else {
        setAuthError('Facebook 登入失敗，請確認 Firebase Console 的 Facebook 設定');
      }
    } finally {
      setSigningInProvider(null);
    }
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string): Promise<boolean> => {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        setAuthError('請輸入電子信箱與密碼');
        return false;
      }
      if (password.length < 6) {
        setAuthError('密碼長度需至少 6 位字元');
        return false;
      }
      setAuthError(null);
      setAuthNotice(null);
      setSigningInProvider('email');
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const cleanName = sanitizeDisplayName(displayName || trimmedEmail.split('@')[0]);
        await updateProfile(cred.user, { displayName: cleanName });
        await sendEmailVerification(cred.user);
        setEmailVerified(false);
        setAuthNotice('驗證信已寄出！請前往您的電子信箱點擊驗證連結，完成後點「我已驗證」。');
        return true;
      } catch (error: unknown) {
        setAuthError(mapEmailAuthError(error, '信箱註冊失敗，請稍後再試'));
        return false;
      } finally {
        setSigningInProvider(null);
      }
    },
    [],
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        setAuthError('請輸入電子信箱與密碼');
        return false;
      }
      setAuthError(null);
      setAuthNotice(null);
      setSigningInProvider('email');
      try {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        setEmailVerified(Boolean(cred.user.emailVerified));
        if (!cred.user.emailVerified) {
          setAuthNotice('帳號尚未完成信箱驗證，請至信箱點擊驗證連結後按「我已驗證」以啟用雲端存檔。');
        }
        return true;
      } catch (error: unknown) {
        setAuthError(mapEmailAuthError(error, '信箱登入失敗，請稍後再試'));
        return false;
      } finally {
        setSigningInProvider(null);
      }
    },
    [],
  );

  const resendVerificationEmail = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice('已重新寄出信箱驗證連結，請檢查收件匣與垃圾郵件夾。');
      return true;
    } catch (error: unknown) {
      setAuthError(mapEmailAuthError(error, '重寄驗證信失敗，請稍後再試'));
      return false;
    }
  }, []);

  const refreshEmailVerification = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setAuthError(null);
    setAuthNotice(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const verified = Boolean(auth.currentUser.emailVerified);
      setEmailVerified(verified);
      if (verified) {
        setAuthNotice('信箱驗證成功！已解鎖雲端指揮官戰績存檔。');
      } else {
        setAuthError('尚未偵測到驗證完成，請先點擊信箱內的驗證連結後再試');
      }
      return verified;
    } catch {
      setAuthError('重新檢查驗證狀態失敗，請稍後再試');
      return false;
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<boolean> => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setAuthError('請先輸入要重設密碼的電子信箱');
      return false;
    }
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setAuthNotice('已寄出密碼重設信，請前往信箱設定新密碼。');
      return true;
    } catch (error: unknown) {
      setAuthError(mapEmailAuthError(error, '寄送重設密碼信失敗，請確認信箱是否正確'));
      return false;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signOut(auth);
      setProfile(null);
      setEmailVerified(false);
    } catch {
      setAuthError('登出失敗，請稍後再試');
    }
  }, []);

  const saveCommanderRecord = useCallback(
    async (record: BattleRecordInput): Promise<boolean> => {
      if (!user || !UID_PATTERN.test(user.uid)) return false;
      if (!isSocialWriteEligible(user, emailVerified)) {
        setAuthError('請先完成電子信箱驗證後再儲存戰績');
        return false;
      }

      const userDocPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      setSavingRecord(true);
      setAuthError(null);

      try {
        const cleanName = sanitizeDisplayName(user.displayName || user.email?.split('@')[0]);
        const cleanPhoto = sanitizePhotoUrl(user.photoURL);
        const nextKills = Math.max(
          profile?.bestEnemyKills ?? 0,
          clampStatInt(record.enemyKills, 0, 1000000),
        );
        const nextRescues = Math.max(
          profile?.bestHospitalRescues ?? 0,
          clampStatInt(record.hospitalRescues, 0, 1000000),
        );
        const nextNanjingPct = Math.max(
          profile?.bestNanjingPct ?? 0,
          clampStatInt(record.nanjingPct, 0, 100),
        );
        const nextOrder = sanitizeArmyOrder(record.lastOrder);

        const existingSnap = await getDoc(userRef);
        if (!existingSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: cleanName,
            photoURL: cleanPhoto,
            bestEnemyKills: nextKills,
            bestHospitalRescues: nextRescues,
            bestNanjingPct: nextNanjingPct,
            lastOrder: nextOrder,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(userRef, {
            displayName: cleanName,
            photoURL: cleanPhoto,
            bestEnemyKills: nextKills,
            bestHospitalRescues: nextRescues,
            bestNanjingPct: nextNanjingPct,
            lastOrder: nextOrder,
            updatedAt: serverTimestamp(),
          });
        }
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, userDocPath);
      } finally {
        setSavingRecord(false);
      }
    },
    [emailVerified, profile, user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        emailVerified,
        profile,
        signingIn,
        signingInProvider,
        savingRecord,
        authError,
        authNotice,
        clearAuthError,
        clearAuthNotice,
        signInWithGoogle,
        signInWithFacebook,
        signUpWithEmail,
        signInWithEmail,
        resendVerificationEmail,
        refreshEmailVerification,
        sendPasswordReset,
        signOutUser,
        saveCommanderRecord,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
