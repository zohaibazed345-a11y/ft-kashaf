'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Capacitor } from '@capacitor/core';
import { FtPreloader } from '@/components/common/ft-preloader';
import { useAuth } from '@/components/providers/auth-provider';

export default function HomePage() {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  React.useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      router.replace('/driver');
      return;
    }
    if (isLoading) return;
    if (isAuthenticated) {
      router.replace('/dashboard');
    } else {
      router.replace('/login');
    }
  }, [router, isAuthenticated, isLoading]);

  return (
    <div className="min-h-screen bg-white text-[#162657]">
      <FtPreloader label="FT International Services" />
    </div>
  );
}
