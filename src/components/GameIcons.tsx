export function TitleLockup() {
  return (
    <svg
      viewBox="0 0 540 128"
      className="w-full max-w-[460px] h-auto"
      role="img"
      aria-label="Sunstone Labyrinth"
    >
      <defs>
        <linearGradient id="sunGold" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="55%" stopColor="#e09f3e" />
          <stop offset="100%" stopColor="#9c661c" />
        </linearGradient>
        <linearGradient id="gemTeal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#7ae5d7" />
          <stop offset="100%" stopColor="#1b8a7e" />
        </linearGradient>
      </defs>

      {/* Ornate temple emblem */}
      <g transform="translate(270, 26)">
        <line x1="-170" y1="0" x2="-28" y2="0" stroke="url(#sunGold)" strokeWidth="1.2" opacity="0.7" />
        <line x1="28" y1="0" x2="170" y2="0" stroke="url(#sunGold)" strokeWidth="1.2" opacity="0.7" />
        <polygon points="0,-16 14,0 0,16 -14,0" fill="none" stroke="url(#sunGold)" strokeWidth="1.6" />
        <polygon points="0,-9 8,0 0,9 -8,0" fill="url(#gemTeal)" />
      </g>

      <text
        x="270"
        y="78"
        textAnchor="middle"
        fill="url(#sunGold)"
        fontFamily="Cinzel, Georgia, serif"
        fontWeight="700"
        fontSize="44"
        letterSpacing="6"
      >
        SUNSTONE
      </text>
      <text
        x="270"
        y="112"
        textAnchor="middle"
        fill="#f5ebd6"
        fontFamily="Cinzel, Georgia, serif"
        fontWeight="600"
        fontSize="24"
        letterSpacing="12"
      >
        LABYRINTH
      </text>
    </svg>
  );
}

export function GemIcon({ color = '#2EC4B6', size = 18 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <polygon points="12,2 20,9 12,22 4,9" fill={color} stroke="#101418" strokeWidth="1.4" />
      <polygon points="12,2 16,9 12,13 8,9" fill="#ffffff" fillOpacity="0.38" />
    </svg>
  );
}

export function HeartIcon({ filled, size = 20 }: { filled: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        d="M12 21s-7.5-4.6-9.5-9.2C.9 8.1 3.3 4.5 7 4.5c2 0 3.7 1 5 2.7 1.3-1.7 3-2.7 5-2.7 3.7 0 6.1 3.6 4.5 7.3C19.5 16.4 12 21 12 21z"
        fill={filled ? '#e63946' : 'rgba(255,255,255,0.12)'}
        stroke={filled ? '#ffb4ba' : 'rgba(255,255,255,0.28)'}
        strokeWidth="1.4"
      />
    </svg>
  );
}

export function ShieldIcon({ active, size = 20 }: { active: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        d="M12 2.5L4.5 5.6v5.7c0 4.8 3.2 9.1 7.5 10.2 4.3-1.1 7.5-5.4 7.5-10.2V5.6L12 2.5z"
        fill={active ? '#3b82f6' : 'rgba(255,255,255,0.08)'}
        stroke={active ? '#bfdbfe' : 'rgba(255,255,255,0.22)'}
        strokeWidth="1.4"
      />
    </svg>
  );
}

export function KeyIcon({ color = '#fde047', size = 18 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <circle cx="8" cy="12" r="4.5" fill={color} stroke="#14171c" strokeWidth="1.4" />
      <circle cx="8" cy="12" r="1.6" fill="#14171c" />
      <path
        d="M12.2 12h9.2M18 12v3.2M20.8 12v2.4"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

