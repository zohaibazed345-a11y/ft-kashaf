'use client';

import * as React from 'react';
import Link from 'next/link';
import { ShieldAlert, LogIn } from 'lucide-react';
import type { UserRole } from '@/db/schema';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';

export interface RoleGateProps {
  allowedRoles: readonly UserRole[];
  children: React.ReactNode;
}

export function RoleGate({ allowedRoles, children }: RoleGateProps) {
  const { isAuthenticated, isLoading, hasRole, role } = useAuth();
  const { isRtl } = useLanguage();

  if (isLoading) {
    return (
      <div className="flex min-h-[240px] items-center justify-center p-6">
        <p className="text-base font-bold text-slate-600">
          {isRtl ? 'جاري التحقق من الجلسة...' : 'Verifying session...'}
        </p>
      </div>
    );
  }

  if (!isAuthenticated || !hasRole(allowedRoles)) {
    return (
      <div className="mx-auto my-10 max-w-lg rounded-2xl border-2 border-offline-amber bg-offline-amber-light p-6 text-slate-deep">
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-7 w-7 shrink-0 text-offline-amber" />
          <h2 className="text-xl font-extrabold">
            {isRtl ? 'صلاحية الوصول مطلوبة' : 'Authorized Access Required'}
          </h2>
        </div>

        <p className="mt-3 text-sm font-semibold text-slate-700">
          {isAuthenticated
            ? isRtl
              ? `حسابك الحالي (${role}) لا يملك صلاحية الوصول إلى هذه الصفحة.`
              : `Your current role (${role}) does not have permission to view this section.`
            : isRtl
              ? 'يرجى تسجيل الدخول للمتابعة. تدعم الجلسة العمل دون اتصال لمدة ٧ أيام.'
              : 'Please sign in to continue. Sessions remain valid offline for up to 7 days.'}
        </p>

        <div className="mt-5">
          <Link href="/login">
            <Button variant="primary" className="w-full">
              <LogIn className="h-5 w-5" />
              <span>{isRtl ? 'تسجيل الدخول' : 'Sign In'}</span>
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
