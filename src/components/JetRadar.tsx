import type { RadarBlip } from '../jet/types';

interface JetRadarProps {
  blips: RadarBlip[];
  headingDeg: number;
}

export function JetRadar({ blips, headingDeg }: JetRadarProps) {
  const size = 126;
  const cx = size / 2;
  const cy = size / 2;
  const rad = size * 0.44;

  return (
    <div
      className="pointer-events-none relative rounded-full border border-[#38bdf8]/40 p-1 shadow-lg"
      style={{ backgroundColor: 'rgba(8, 15, 24, 0.78)' }}
      aria-label="Airborne radar"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <circle cx={cx} cy={cy} r={rad} fill="rgba(14, 165, 233, 0.06)" stroke="rgba(56, 189, 248, 0.3)" strokeWidth="1" />
        <circle cx={cx} cy={cy} r={rad * 0.66} fill="none" stroke="rgba(56, 189, 248, 0.16)" strokeWidth="0.8" />
        <circle cx={cx} cy={cy} r={rad * 0.33} fill="none" stroke="rgba(56, 189, 248, 0.16)" strokeWidth="0.8" />
        <line x1={cx - rad} y1={cy} x2={cx + rad} y2={cy} stroke="rgba(56, 189, 248, 0.15)" strokeWidth="0.8" />
        <line x1={cx} y1={cy - rad} x2={cx} y2={cy + rad} stroke="rgba(56, 189, 248, 0.15)" strokeWidth="0.8" />

        {/* Radar blips */}
        {blips.map((b, i) => {
          const bx = cx + b.x * rad;
          const by = cy + b.y * rad;
          if (b.kind === 'remote') {
            return (
              <polygon
                key={`rp-${i}`}
                points={`${bx},${by - 5} ${bx + 4.4},${by} ${bx},${by + 5} ${bx - 4.4},${by}`}
                fill="#fb7185"
                stroke="#fff"
                strokeWidth="1"
              />
            );
          }
          if (b.kind === 'jet') {
            return (
              <polygon
                key={`j-${i}`}
                points={`${bx},${by - 4.2} ${bx + 3.6},${by} ${bx},${by + 4.2} ${bx - 3.6},${by}`}
                fill="#ef4444"
                stroke="#fff"
                strokeWidth="0.6"
              />
            );
          }
          if (b.kind === 'tower') {
            return <rect key={`t-${i}`} x={bx - 3} y={by - 3} width={6} height={6} fill="#f59e0b" />;
          }
          if (b.kind === 'missile') {
            return <circle key={`m-${i}`} cx={bx} cy={by} r={3.5} fill="#ffffff" stroke="#ef4444" strokeWidth="1.2" />;
          }
          return <circle key={`r-${i}`} cx={bx} cy={by} r={3.2} fill="none" stroke="#38bdf8" strokeWidth="1.4" />;
        })}

        {/* Player aircraft chevron */}
        <polygon points={`${cx},${cy - 5.5} ${cx + 4},${cy + 4} ${cx},${cy + 1.6} ${cx - 4},${cy + 4}`} fill="#e0f2fe" />
        <text
          x={cx}
          y={13}
          textAnchor="middle"
          fill="#7dd3fc"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
        >
          {String(headingDeg).padStart(3, '0')}°
        </text>
      </svg>
    </div>
  );
}
