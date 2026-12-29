export function JetTitleLockup() {
  return (
    <svg
      viewBox="0 0 560 120"
      className="w-full max-w-[480px] h-auto"
      role="img"
      aria-label="Strike Horizon"
    >
      <defs>
        <linearGradient id="skySteel" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#cbd5e1" />
          <stop offset="100%" stopColor="#64748b" />
        </linearGradient>
        <linearGradient id="jetAccent" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>

      {/* Fighter Delta Wing Crest */}
      <g transform="translate(280, 24)">
        <line x1="-185" y1="0" x2="-42" y2="0" stroke="url(#jetAccent)" strokeWidth="1.5" opacity="0.7" />
        <line x1="42" y1="0" x2="185" y2="0" stroke="url(#jetAccent)" strokeWidth="1.5" opacity="0.7" />
        <polygon points="0,-14 26,8 8,4 0,10 -8,4 -26,8" fill="url(#jetAccent)" />
      </g>

      <text
        x="280"
        y="74"
        textAnchor="middle"
        fill="url(#skySteel)"
        fontFamily="Chakra Petch, sans-serif"
        fontWeight="700"
        fontSize="50"
        letterSpacing="8"
      >
        STRIKE
      </text>
      <text
        x="280"
        y="108"
        textAnchor="middle"
        fill="#38bdf8"
        fontFamily="Chakra Petch, sans-serif"
        fontWeight="600"
        fontSize="24"
        letterSpacing="14"
      >
        HORIZON
      </text>
    </svg>
  );
}
