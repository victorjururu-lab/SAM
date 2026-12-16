import React from "react";

export interface SamLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

/**
 * Logotipo oficial do SAM — ilustração em medalhão de pergaminho, tinta nanquim e marcador carmesim.
 */
export function SamLogo({
  size = 28,
  showWordmark = true,
  className = "",
}: SamLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <img
        src="/sam-logo.jpg"
        alt="SAM"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="rounded-full object-cover ring-1 ring-sam-border-strong/60 shrink-0"
      />

      {showWordmark && (
        <span className="font-serif font-semibold tracking-tight text-lg text-sam-ink-primary">
          SAM
        </span>
      )}
    </div>
  );
}
