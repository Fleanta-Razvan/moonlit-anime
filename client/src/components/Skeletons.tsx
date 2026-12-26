import React from 'react';

export function DiscoverHeroSkeleton() {
  return (
    <div className="space-y-10">
      {/* Full-bleed hero aspect skeleton */}
      <div className="ac-skeleton relative h-[460px] w-full rounded-[28px] sm:h-[520px] lg:h-[560px]">
        <div className="absolute bottom-8 left-6 right-6 max-w-xl space-y-4 sm:bottom-12 sm:left-12">
          <div className="h-4 w-32 rounded-full bg-white/[0.08]" />
          <div className="h-12 w-4/5 rounded-2xl bg-white/[0.09]" />
          <div className="h-4 w-64 rounded-full bg-white/[0.07]" />
          <div className="h-4 w-full max-w-md rounded-full bg-white/[0.06]" />
          <div className="flex gap-3 pt-2">
            <div className="h-12 w-36 rounded-full bg-white/[0.12]" />
            <div className="h-12 w-28 rounded-full bg-white/[0.07]" />
            <div className="h-12 w-28 rounded-full bg-white/[0.06]" />
          </div>
        </div>
      </div>

      {/* Carousel skeleton */}
      <div className="space-y-4">
        <div className="h-5 w-44 rounded-lg bg-white/[0.07]" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="ac-skeleton aspect-[2/3] rounded-2xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function PosterWallSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-2">
          <div className="ac-skeleton aspect-[2/3] w-full rounded-2xl" />
          <div className="h-3.5 w-3/4 rounded-md bg-white/[0.05] sm:hidden" />
        </div>
      ))}
    </div>
  );
}

export function DetailSheetSkeleton() {
  return (
    <div className="space-y-6 p-6">
      <div className="ac-skeleton h-52 w-full rounded-2xl" />
      <div className="space-y-2.5">
        <div className="ac-skeleton h-7 w-2/3 rounded-xl" />
        <div className="ac-skeleton h-4 w-1/2 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="ac-skeleton h-12 rounded-xl" />
        ))}
      </div>
      <div className="ac-skeleton h-36 w-full rounded-2xl" />
    </div>
  );
}
