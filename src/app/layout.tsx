import type { Metadata, Viewport } from 'next';
import { LanguageProvider } from '@/components/providers/language-provider';
import { AuthProvider } from '@/components/providers/auth-provider';
import { OtaUpdater } from '@/components/providers/ota-updater';
import './globals.css';

export const metadata: Metadata = {
  title: 'FT Kashaf — Umrah Transport Services',
  description:
    'FT International Services — Umrah Transport & Journey Manifest Platform for Drivers and Operations.',
  manifest: '/manifest.json',
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/apple-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#162657',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ur" dir="rtl" suppressHydrationWarning>
      <body className="bg-surface-pure text-slate-deep antialiased">
        <LanguageProvider>
          <AuthProvider>
            <OtaUpdater />
            {children}
          </AuthProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
