import { type FormEvent, useState } from 'react';
import { useAuthStore } from '../bridge/authStore';

type AuthMode = 'login' | 'register';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateForm(mode: AuthMode, email: string, password: string, characterName: string): string | null {
  const trimmedEmail = email.trim();
  if (!EMAIL_PATTERN.test(trimmedEmail)) {
    return 'Enter a valid email address.';
  }
  if (mode === 'login') {
    if (password.length === 0) {
      return 'Password is required.';
    }
    return null;
  }
  if (password.length < 8 || password.length > 128) {
    return 'Password must be between 8 and 128 characters.';
  }
  const trimmedName = characterName.trim();
  if (trimmedName.length < 3 || trimmedName.length > 24) {
    return 'Character name must be 3 to 24 characters.';
  }
  return null;
}

export function AuthOverlay() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const isSubmitting = useAuthStore((s) => s.isSubmitting);
  const serverError = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setValidationError(null);
    clearError();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const clientError = validateForm(mode, email, password, characterName);
    if (clientError !== null) {
      setValidationError(clientError);
      return;
    }

    setValidationError(null);
    clearError();

    if (mode === 'login') {
      void login(email.trim(), password);
    } else {
      void register(email.trim(), password, characterName.trim());
    }
  };

  const displayError = validationError ?? serverError;

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-[#0B0E14]/65 px-4 backdrop-blur-[2px]">
      <section
        aria-label="Sanctuary Authentication"
        className="w-full max-w-md rounded-sm border border-[#263042] bg-[#141923]/92 p-6 shadow-2xl backdrop-blur-md"
      >
        <header className="border-b border-[#263042] pb-4 text-center">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8C96A8]">
            Sanctuary Outpost
          </p>
          <h1 className="mt-1 font-display text-xl font-semibold tracking-wider text-[#E6A145]">
            KINGDOMS OF RUIN
          </h1>
          <p className="mt-1 text-xs text-[#8C96A8]">
            {mode === 'login'
              ? 'Reclaim your survivor record and enter the rift.'
              : 'Forge a survivor profile bound to the Shattered Crypt.'}
          </p>
        </header>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-sm border border-[#263042] bg-[#0B0E14]/80 p-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => switchMode('login')}
            className={`cursor-pointer rounded-sm py-1.5 font-mono text-xs font-medium transition-colors ${
              mode === 'login'
                ? 'bg-[#1F2736] text-[#E6A145] border border-[#263042]'
                : 'text-[#8C96A8] hover:text-[#E8E6DF]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => switchMode('register')}
            className={`cursor-pointer rounded-sm py-1.5 font-mono text-xs font-medium transition-colors ${
              mode === 'register'
                ? 'bg-[#1F2736] text-[#E6A145] border border-[#263042]'
                : 'text-[#8C96A8] hover:text-[#E8E6DF]'
            }`}
          >
            Create Survivor
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3.5">
          <div>
            <label htmlFor="auth-email" className="block font-mono text-[11px] uppercase tracking-wider text-[#8C96A8]">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              disabled={isSubmitting}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="warden@sanctuary.org"
              className="mt-1 w-full rounded-sm border border-[#263042] bg-[#0B0E14]/90 px-3 py-2 text-sm text-[#E8E6DF] placeholder-[#8C96A8]/50 outline-none transition-colors focus:border-[#E6A145] disabled:opacity-60"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label htmlFor="auth-char-name" className="block font-mono text-[11px] uppercase tracking-wider text-[#8C96A8]">
                Character Name
              </label>
              <input
                id="auth-char-name"
                type="text"
                autoComplete="nickname"
                disabled={isSubmitting}
                maxLength={24}
                value={characterName}
                onChange={(e) => setCharacterName(e.target.value)}
                placeholder="Kaelen (3-24 chars)"
                className="mt-1 w-full rounded-sm border border-[#263042] bg-[#0B0E14]/90 px-3 py-2 text-sm text-[#E8E6DF] placeholder-[#8C96A8]/50 outline-none transition-colors focus:border-[#E6A145] disabled:opacity-60"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-password" className="block font-mono text-[11px] uppercase tracking-wider text-[#8C96A8]">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              disabled={isSubmitting}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
              className="mt-1 w-full rounded-sm border border-[#263042] bg-[#0B0E14]/90 px-3 py-2 text-sm text-[#E8E6DF] placeholder-[#8C96A8]/50 outline-none transition-colors focus:border-[#E6A145] disabled:opacity-60"
            />
          </div>

          {displayError !== null && (
            <div
              role="alert"
              className="rounded-sm border border-[#DC2626] bg-[#0B0E14]/90 px-3 py-2 font-mono text-xs text-[#DC2626]"
            >
              {displayError}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-1 w-full cursor-pointer rounded-sm bg-[#E6A145] px-4 py-2.5 font-display text-sm font-semibold tracking-wider text-[#0B0E14] transition-colors hover:bg-[#C99A5B] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting
              ? mode === 'login'
                ? 'ENTERING SANCTUARY...'
                : 'FORGING SURVIVOR...'
              : mode === 'login'
                ? 'SIGN IN'
                : 'CREATE SURVIVOR'}
          </button>
        </form>
      </section>
    </div>
  );
}
