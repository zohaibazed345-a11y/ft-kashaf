'use client';

import * as React from 'react';

export interface FtPreloaderProps {
  label?: string;
}

export function FtPreloader({ label = 'FT International Services' }: FtPreloaderProps) {
  return (
    <div className="ft-fade-up flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 py-12 text-center">
      <div className="relative flex h-20 w-20 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-saudi-green/20 motion-reduce:animate-none" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icons/icon-192.png"
          alt="FT International Services"
          className="relative h-16 w-16 rounded-2xl shadow-md ring-2 ring-saudi-green/20"
        />
      </div>
      <p className="text-sm font-extrabold tracking-wide text-slate-700">{label}</p>
    </div>
  );
}
