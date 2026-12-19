import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  LogOut,
  Mail,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface GoogleAuthControlProps {
  isNightTheme: boolean;
  enemyKills: number;
  hospitalRescues: number;
  nanjingPct: number;
  armyOrder: string;
  onRecordSaved?: (kills: number, nanjingPct: number) => void;
}

function GoogleLogoIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function FacebookLogoIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#1877F2"
        d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97h-1.513c-1.491 0-1.956.93-1.956 1.886v2.268h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"
      />
      <path
        fill="#FFFFFF"
        d="M16.671 15.563l.532-3.49h-3.328V9.805c0-.955.465-1.886 1.956-1.886h1.513v-2.97s-1.374-.236-2.686-.236c-2.741 0-4.533 1.672-4.533 4.697v2.663H7.078v3.49h3.047V24a12.09 12.09 0 0 0 3.75 0v-8.437h2.796z"
      />
    </svg>
  );
}

export function GoogleAuthControl({
  isNightTheme,
  enemyKills,
  hospitalRescues,
  nanjingPct,
  armyOrder,
  onRecordSaved,
}: GoogleAuthControlProps) {
  const {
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
  } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const [emailPanelOpen, setEmailPanelOpen] = useState(false);
  const [emailTab, setEmailTab] = useState<'login' | 'register'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (user) {
      setEmailPanelOpen(false);
    }
  }, [user]);

  useEffect(() => {
    if (!menuOpen && !emailPanelOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setEmailPanelOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen, emailPanelOpen]);

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok =
      emailTab === 'register'
        ? await signUpWithEmail(emailInput, passwordInput, nameInput)
        : await signInWithEmail(emailInput, passwordInput);
    if (ok) {
      setPasswordInput('');
      setEmailPanelOpen(false);
      setMenuOpen(true);
    }
  };

  const handleSaveRecord = async () => {
    try {
      const ok = await saveCommanderRecord({
        enemyKills,
        hospitalRescues,
        nanjingPct,
        lastOrder: armyOrder,
      });
      if (ok) {
        setSavedToast(true);
        onRecordSaved?.(
          Math.max(profile?.bestEnemyKills ?? 0, enemyKills),
          Math.max(profile?.bestNanjingPct ?? 0, nanjingPct),
        );
        window.setTimeout(() => setSavedToast(false), 2200);
      }
    } catch (err) {
      console.error('Failed to save commander record:', err);
    }
  };

  const displayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || '前線指揮官';
  const avatarUrl = !avatarFailed ? profile?.photoURL || user?.photoURL || '' : '';
  const initialChar = displayName.trim().charAt(0).toUpperCase() || '指';
  const isFacebookUser = Boolean(
    user?.providerData?.some((p) => p.providerId === 'facebook.com'),
  );
  const isGoogleUser = Boolean(
    user?.providerData?.some((p) => p.providerId === 'google.com'),
  );
  const providerName = isFacebookUser ? 'Facebook' : isGoogleUser ? 'Google' : '電子信箱';
  const needsEmailVerification = Boolean(user && !emailVerified && !isFacebookUser);

  const inputClass = isNightTheme
    ? 'w-full rounded-md border border-white/15 bg-white/6 px-2.5 py-1.5 text-xs text-[#f1ede6] placeholder:text-white/40 focus:border-amber-300/60 focus:outline-none'
    : 'w-full rounded-md border border-black/15 bg-white px-2.5 py-1.5 text-xs text-[#1e1d1a] placeholder:text-black/40 focus:border-[#8f3808]/60 focus:outline-none';

  return (
    <div ref={menuRef} className="relative flex items-center">
      {!user ? (
        <div className="flex items-center gap-1" role="group" aria-label="帳號登入">
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={!authReady || signingIn}
            title="使用 Google 帳號登入並雲端儲存您的指揮官戰績"
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
              isNightTheme
                ? 'bg-[#13161f]/92 border-white/15 text-[#f3efe7] hover:bg-[#1e2433]'
                : 'bg-[#fdfbf6]/95 border-[#1e1d1a]/18 text-[#1e1d1a] hover:bg-white shadow-xs'
            }`}
          >
            <GoogleLogoIcon />
            <span>{signingInProvider === 'google' ? '登入中...' : 'Google'}</span>
          </button>

          <button
            type="button"
            onClick={() => void signInWithFacebook()}
            disabled={!authReady || signingIn}
            title="使用 Facebook 帳號登入並雲端儲存您的指揮官戰績"
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
              isNightTheme
                ? 'bg-[#131a2c]/92 border-[#1877F2]/45 text-[#dceaff] hover:bg-[#182644]'
                : 'bg-[#f4f8ff]/95 border-[#1877F2]/35 text-[#14438a] hover:bg-white shadow-xs'
            }`}
          >
            <FacebookLogoIcon />
            <span>{signingInProvider === 'facebook' ? '登入中...' : 'FB'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              clearAuthError();
              clearAuthNotice();
              setEmailPanelOpen((prev) => !prev);
            }}
            disabled={!authReady || signingIn}
            title="使用電子信箱驗證註冊或登入"
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
              emailPanelOpen
                ? isNightTheme
                  ? 'bg-amber-400/20 border-amber-300/50 text-amber-200'
                  : 'bg-[#8f3808]/12 border-[#8f3808]/45 text-[#8f3808]'
                : isNightTheme
                  ? 'bg-[#13161f]/92 border-amber-300/30 text-amber-200 hover:bg-[#1f2433]'
                  : 'bg-[#fdfbf6]/95 border-[#8f3808]/28 text-[#6e2a06] hover:bg-white shadow-xs'
            }`}
          >
            <Mail className="h-3.5 w-3.5 shrink-0" />
            <span>{signingInProvider === 'email' ? '驗證中...' : '信箱登入'}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          title={`已透過 ${providerName} 登入：${displayName}`}
          className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            needsEmailVerification
              ? isNightTheme
                ? 'bg-[#221a10]/92 border-amber-400/50 text-amber-200 hover:bg-[#2d2215]'
                : 'bg-amber-50/95 border-amber-500/45 text-amber-900 hover:bg-amber-100/80'
              : isNightTheme
                ? 'bg-[#13161f]/92 border-emerald-400/35 text-[#f3efe7] hover:bg-[#1c2231]'
                : 'bg-[#f7f4ec]/95 border-[#245e3e]/35 text-[#1e1d1a] hover:bg-white'
          }`}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="h-4 w-4 rounded-full object-cover ring-1 ring-emerald-400/50"
            />
          ) : (
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
              {initialChar}
            </span>
          )}
          <span className="max-w-[88px] truncate">{displayName}</span>
          {needsEmailVerification && (
            <span className="rounded bg-amber-500/25 px-1 text-[10px] font-semibold">待驗證</span>
          )}
          <ChevronDown className="h-3 w-3 opacity-70" />
        </button>
      )}

      {emailPanelOpen && !user && (
        <div
          className={`absolute right-0 top-full mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border p-3 shadow-2xl backdrop-blur-md z-50 ${
            isNightTheme
              ? 'bg-[#121621]/96 border-white/15 text-[#f1ede6]'
              : 'bg-[#faf7ef]/97 border-[#1e1d1a]/18 text-[#1e1d1a]'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1 rounded-lg bg-current/6 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setEmailTab('login');
                  clearAuthError();
                }}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  emailTab === 'login'
                    ? isNightTheme
                      ? 'bg-amber-400/25 text-amber-200'
                      : 'bg-white text-[#1e1d1a] shadow-xs'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                信箱登入
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmailTab('register');
                  clearAuthError();
                }}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  emailTab === 'register'
                    ? isNightTheme
                      ? 'bg-amber-400/25 text-amber-200'
                      : 'bg-white text-[#1e1d1a] shadow-xs'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                註冊並驗證
              </button>
            </div>
            <button
              type="button"
              onClick={() => setEmailPanelOpen(false)}
              aria-label="關閉信箱登入視窗"
              className="opacity-65 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <form onSubmit={(e) => void handleEmailSubmit(e)} className="flex flex-col gap-2">
            {emailTab === 'register' && (
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="指揮官暱稱（選填）"
                maxLength={80}
                className={inputClass}
              />
            )}
            <input
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="電子信箱 (example@mail.com)"
              autoComplete="email"
              className={inputClass}
            />
            <input
              type="password"
              required
              minLength={6}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="密碼（至少 6 位字元）"
              autoComplete={emailTab === 'register' ? 'new-password' : 'current-password'}
              className={inputClass}
            />

            <button
              type="submit"
              disabled={signingIn}
              className={`mt-0.5 flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                isNightTheme
                  ? 'border-amber-300/40 bg-amber-400/22 text-amber-100 hover:bg-amber-400/32'
                  : 'border-[#8f3808]/35 bg-[#8f3808] text-white hover:bg-[#752d06]'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>
                {signingInProvider === 'email'
                  ? '處理中...'
                  : emailTab === 'register'
                    ? '註冊並寄送驗證信'
                    : '以信箱登入'}
              </span>
            </button>

            {emailTab === 'login' && (
              <button
                type="button"
                onClick={() => void sendPasswordReset(emailInput)}
                className="self-end text-[11px] opacity-75 hover:opacity-100 underline cursor-pointer"
              >
                忘記密碼？寄送重設信
              </button>
            )}
          </form>
        </div>
      )}

      {menuOpen && user && (
        <div
          className={`absolute right-0 top-full mt-1.5 w-68 max-w-[calc(100vw-1.5rem)] rounded-xl border p-3 shadow-xl backdrop-blur-md z-50 ${
            isNightTheme
              ? 'bg-[#121621]/95 border-white/15 text-[#f1ede6]'
              : 'bg-[#faf7ef]/96 border-[#1e1d1a]/18 text-[#1e1d1a]'
          }`}
        >
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-current/10">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-8 w-8 rounded-full object-cover ring-1 ring-emerald-400/40"
              />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                {initialChar}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 text-xs font-semibold truncate">
                <span className="truncate">{displayName}</span>
                {needsEmailVerification ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                )}
              </div>
              <div className="text-[11px] opacity-65 truncate">
                {user.email || `${providerName} 帳號`}
              </div>
            </div>
          </div>

          {needsEmailVerification && (
            <div
              className={`mt-2.5 rounded-lg border p-2 text-[11px] leading-snug ${
                isNightTheme
                  ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
                  : 'border-amber-500/35 bg-amber-50 text-amber-900'
              }`}
            >
              <div>尚未完成信箱驗證，請至信箱點擊驗證連結以啟用雲端存檔。</div>
              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="button"
                  disabled={checkingVerify}
                  onClick={() => {
                    setCheckingVerify(true);
                    void refreshEmailVerification().finally(() => setCheckingVerify(false));
                  }}
                  className="flex flex-1 items-center justify-center gap-1 rounded border border-current/30 bg-current/10 px-1.5 py-1 text-[11px] font-medium hover:bg-current/18 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`h-3 w-3 ${checkingVerify ? 'animate-spin' : ''}`} />
                  <span>我已驗證</span>
                </button>
                <button
                  type="button"
                  disabled={resendingVerify}
                  onClick={() => {
                    setResendingVerify(true);
                    void resendVerificationEmail().finally(() => setResendingVerify(false));
                  }}
                  className="flex flex-1 items-center justify-center gap-1 rounded border border-current/30 bg-current/10 px-1.5 py-1 text-[11px] font-medium hover:bg-current/18 cursor-pointer disabled:opacity-60"
                >
                  <Send className="h-3 w-3" />
                  <span>重寄驗證信</span>
                </button>
              </div>
            </div>
          )}

          <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
            <div
              className={`rounded-md border px-1.5 py-1.5 ${
                isNightTheme ? 'bg-white/5 border-white/10' : 'bg-black/4 border-black/10'
              }`}
            >
              <div className="text-[10px] opacity-65">最高擊斃</div>
              <div className="font-mono-tech text-xs font-semibold tabular-nums">
                {profile?.bestEnemyKills ?? 0}
              </div>
            </div>
            <div
              className={`rounded-md border px-1.5 py-1.5 ${
                isNightTheme ? 'bg-white/5 border-white/10' : 'bg-black/4 border-black/10'
              }`}
            >
              <div className="text-[10px] opacity-65">戰地救治</div>
              <div className="font-mono-tech text-xs font-semibold tabular-nums">
                {profile?.bestHospitalRescues ?? 0}
              </div>
            </div>
            <div
              className={`rounded-md border px-1.5 py-1.5 ${
                isNightTheme ? 'bg-white/5 border-white/10' : 'bg-black/4 border-black/10'
              }`}
            >
              <div className="text-[10px] opacity-65">南京築城</div>
              <div className="font-mono-tech text-xs font-semibold tabular-nums">
                {profile?.bestNanjingPct ?? 0}%
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => void handleSaveRecord()}
              disabled={savingRecord || needsEmailVerification}
              className={`flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                isNightTheme
                  ? 'border-emerald-400/35 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/28'
                  : 'border-[#245e3e]/30 bg-[#245e3e]/12 text-[#1d4d32] hover:bg-[#245e3e]/20'
              }`}
            >
              {savedToast ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>戰績已同步至雲端</span>
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  <span>{savingRecord ? '儲存中...' : '儲存目前戰績'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void signOutUser();
              }}
              className={`flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                isNightTheme
                  ? 'border-white/12 bg-white/5 text-[#d6dae4] hover:bg-rose-500/20 hover:text-rose-200 hover:border-rose-400/30'
                  : 'border-black/12 bg-black/4 text-[#3b3832] hover:bg-rose-600/10 hover:text-rose-700 hover:border-rose-600/25'
              }`}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>登出 {providerName} 帳號</span>
            </button>
          </div>
        </div>
      )}

      {(authError || authNotice) && (
        <div
          role={authError ? 'alert' : 'status'}
          className={`absolute right-0 top-full mt-1.5 flex w-72 max-w-[calc(100vw-1.5rem)] items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] shadow-lg z-50 ${
            authError
              ? isNightTheme
                ? 'bg-[#2a1418]/95 border-rose-400/40 text-rose-200'
                : 'bg-rose-50/96 border-rose-300 text-rose-800'
              : isNightTheme
                ? 'bg-[#10241d]/95 border-emerald-400/40 text-emerald-200'
                : 'bg-emerald-50/96 border-emerald-300 text-emerald-900'
          }`}
        >
          <span className="flex-1 leading-snug">{authError || authNotice}</span>
          <button
            type="button"
            onClick={() => {
              clearAuthError();
              clearAuthNotice();
            }}
            aria-label="關閉提示"
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
