'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, LogOut, UserCheck } from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { AppHeader } from '@/components/layout/app-header';
import { Button } from '@/components/ui/button';
import { formatKashafDateTime } from '@/lib/i18n/formatters';
import { clearOfflineWorkspaceForLogout } from '@/lib/offline/offline-store';

export default function LoginPage() {
  const router = useRouter();
  const { locale, dir, t } = useLanguage();
  const { user, isAuthenticated, offlineExpiresAt, login, logout } = useAuth();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const result = await login(email.trim(), password);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? t('auth.signInFailed'));
      return;
    }

    router.push('/');
  };

  const handleLogout = async () => {
    await clearOfflineWorkspaceForLogout();
    await logout();
  };

  return (
    <div dir={dir} className="min-h-screen bg-surface-pure text-slate-deep">
      <AppHeader portalMode="HOME" />

      <main className="mx-auto max-w-xl px-6 py-10">
        <div className="mb-6">
          <h1 className="text-2xl font-extrabold text-slate-deep">
            {t('auth.title')}
          </h1>
          <p className="mt-1.5 text-sm font-medium text-slate-600">
            {t('auth.subtitle')}
          </p>
        </div>

        {isAuthenticated && user ? (
          <section className="rounded-2xl border-2 border-saudi-green bg-saudi-green-light p-6">
            <div className="flex items-center gap-3">
              <UserCheck className="h-7 w-7 shrink-0 text-saudi-green" />
              <div>
                <p className="text-lg font-extrabold text-saudi-green-dark">
                  {t('auth.signedInAs')}
                </p>
                <p className="text-sm font-semibold text-slate-deep">
                  {user.email} ({user.role})
                </p>
              </div>
            </div>

            {offlineExpiresAt && (
              <p className="mt-3 text-xs font-bold text-slate-700">
                {t('auth.offlineValidUntil')}:{' '}
                {formatKashafDateTime(offlineExpiresAt, locale)}
              </p>
            )}

            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href={user.role === 'ADMIN' ? '/dashboard' : '/driver'}
                className="flex-1"
              >
                <Button variant="primary" className="w-full">
                  {user.role === 'ADMIN'
                    ? t('nav.adminPortal')
                    : t('nav.driverWizard')}
                </Button>
              </Link>
              <Button variant="outline" onClick={() => void handleLogout()}>
                <LogOut className="h-5 w-5" />
                <span>{t('auth.signOut')}</span>
              </Button>
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border-2 border-slate-200 bg-surface-muted p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-bold text-slate-deep"
                >
                  {t('auth.emailLabel')}
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  placeholder={t('auth.emailPlaceholder')}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-bold text-slate-deep"
                >
                  {t('auth.passwordLabel')}
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  placeholder={t('auth.passwordPlaceholder')}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border-2 border-red-600 bg-red-50 px-4 py-3 text-sm font-bold text-red-700"
                >
                  {error}
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="w-full"
              >
                <KeyRound className="h-5 w-5" />
                <span>
                  {submitting ? t('auth.signingIn') : t('auth.signInButton')}
                </span>
              </Button>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}
