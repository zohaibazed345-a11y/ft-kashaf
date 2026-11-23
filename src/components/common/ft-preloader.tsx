'use client';

import * as React from 'react';

export interface FtPreloaderProps {
  label?: string;
}

export function FtPreloader({ label = 'FT International Services' }: FtPreloaderProps) {
  return (
    <div className="ft-fade-up flex min-h-[65vh] flex-col items-center justify-center gap-4 px-6 py-12 text-center">
      <div className="relative flex h-24 w-24 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-[#F47C20]/20 motion-reduce:animate-none" />
        <span className="absolute inset-2 rounded-full border-2 border-[#162657]/15" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icons/icon-192.png"
          alt="FT International Services"
          className="ft-logo-float relative h-16 w-16 rounded-2xl shadow-lg ring-2 ring-[#162657]/20"
        />
      </div>
      <div className="space-y-1">
        <p className="text-base font-black tracking-wide text-[#162657]">FT Kashaf</p>
        <p className="text-xs font-bold text-slate-500">{label}</p>
      </div>
    </div>
  );
}
