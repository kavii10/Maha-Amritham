import React from 'react';

interface BrandLogoProps {
  logoUrl?: string | null;
  compact?: boolean;
  darkBg?: boolean;
}

export function BrandLogo({ logoUrl, compact = false, darkBg = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-3">
      {logoUrl ? (
        <img
          src={logoUrl}
          alt="Maha Amritham"
          className="h-10 w-10 rounded-xl object-cover border border-gold/40 bg-white"
        />
      ) : (
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-serif text-lg font-bold tracking-tight shadow-sm ${
            darkBg
              ? 'bg-gold text-forest-800'
              : 'bg-forest text-gold border border-gold/40'
          }`}
        >
          MA
        </div>
      )}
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
