import React from 'react';

interface BrandLogoProps {
  logoUrl?: string | null;
  compact?: boolean;
  darkBg?: boolean;
}

export function BrandLogo({ logoUrl, compact = false, darkBg = false }: BrandLogoProps) {
  const src = logoUrl || '/logo.png';

  return (
    <div className="flex items-center gap-3">
      <img
        src={src}
        alt="Maha Amritham"
        className="h-10 w-10 shrink-0 rounded-xl border border-gold/40 bg-[#F8F3E9] object-cover shadow-sm"
      />
      {!compact && (
        <div className="min-w-0">
          <div
            className={`truncate font-serif text-lg font-bold leading-tight ${
              darkBg ? 'text-white' : 'text-forest'
            }`}
          >
            Maha Amritham
          </div>
          <div
            className={`truncate text-[11px] font-medium ${
              darkBg ? 'text-ivory-200/90' : 'text-ink-muted'
            }`}
          >
            Nutritious Veg Meals for Our Elders
          </div>
        </div>
      )}
    </div>
  );
}
