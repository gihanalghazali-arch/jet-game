import { GEM_META, type MinimapData } from '../game/types';

interface MiniMapProps {
  data: MinimapData;
}

export function MiniMap({ data }: MiniMapProps) {
  const {
    rows,
    cols,
    walls,
    playerX,
    playerZ,
    playerYaw,
    exitX,
    exitZ,
    portalUnlocked,
    gems,
    keys,
    sentinels,
    monsters,
    boulders,
  } = data;
  const size = 152;
  const cell = size / Math.max(rows, cols);
  const offsetX = (size - cols * cell) * 0.5;
  const offsetY = (size - rows * cell) * 0.5;

  const px = offsetX + (playerX + 0.5) * cell;
  const pz = offsetY + (playerZ + 0.5) * cell;
  const ex = offsetX + (exitX + 0.5) * cell;
  const ez = offsetY + (exitZ + 0.5) * cell;

  // Player chevron rotation in SVG coords (0 deg = +Y down = +Z in Three.js)
  const deg = (playerYaw * 180) / Math.PI;

  return (
    <div
      className="pointer-events-none rounded-lg border border-[#d4a14a]/30 p-1.5 shadow-lg"
      style={{ backgroundColor: 'rgba(14, 18, 24, 0.84)' }}
      aria-label="Maze map"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <rect x={offsetX} y={offsetY} width={cols * cell} height={rows * cell} fill="#1d2229" rx={2} />

        {/* Walls */}
        {walls.map((row, r) =>
          row.map((val, c) =>
            val === 1 ? (
              <rect
                key={`${r}-${c}`}
                x={offsetX + c * cell}
                y={offsetY + r * cell}
                width={cell + 0.25}
                height={cell + 0.25}
                fill="#7a6448"
              />
            ) : null
          )
        )}

        {/* Exit portal */}
        <circle
          cx={ex}
          cy={ez}
          r={Math.max(4, cell * 0.42)}
          fill={portalUnlocked ? '#2ec4b6' : '#5b6472'}
          stroke={portalUnlocked ? '#e6fffb' : '#f59e0b'}
          strokeWidth={1.5}
        />

        {/* Gems */}
        {gems.map(
          (g, i) =>
            !g.collected && (
              <rect
                key={`g-${i}`}
                x={offsetX + (g.x + 0.5) * cell - 2.4}
                y={offsetY + (g.z + 0.5) * cell - 2.4}
                width={4.8}
                height={4.8}
                fill={GEM_META[g.type].css}
                transform={`rotate(45 ${offsetX + (g.x + 0.5) * cell} ${offsetY + (g.z + 0.5) * cell})`}
              />
            )
        )}

        {/* Hidden Keys (only shown once player gets within reveal range) */}
        {keys.map(
          (k, i) =>
            !k.collected &&
            k.revealed && (
              <g key={`k-${i}`} transform={`translate(${offsetX + (k.x + 0.5) * cell}, ${offsetY + (k.z + 0.5) * cell})`}>
                <circle cx={0} cy={0} r={4.2} fill="none" stroke="#fde047" strokeWidth={1.1} opacity={0.75} />
                <polygon points="0,-3.1 3.1,0 0,3.1 -3.1,0" fill="#fde047" stroke="#14171c" strokeWidth={0.7} />
              </g>
            )
        )}

        {/* Rolling Physics Boulders */}
        {boulders.map((b, i) => (
          <circle
            key={`b-${i}`}
            cx={offsetX + (b.x + 0.5) * cell}
            cy={offsetY + (b.z + 0.5) * cell}
            r={Math.max(2.2, cell * 0.28)}
            fill="#a8a29e"
            stroke="#1f2937"
            strokeWidth={0.8}
          />
        ))}

        {/* Sentinels */}
        {sentinels.map((s, i) => (
          <circle
            key={`sn-${i}`}
            cx={offsetX + (s.x + 0.5) * cell}
            cy={offsetY + (s.z + 0.5) * cell}
            r={2.5}
            fill={s.stunned ? '#60a5fa' : '#f97316'}
            stroke="#111"
            strokeWidth={0.7}
          />
        ))}

        {/* Big Monster markers */}
        {monsters.map((m, i) => {
          const fill = m.stunned
            ? '#60a5fa'
            : i === 0
              ? m.chasing
                ? '#ff2d20'
                : '#dc2626'
              : m.chasing
                ? '#2ec4b6'
                : '#0d9488';
          return (
            <g
              key={`m-${i}`}
              transform={`translate(${offsetX + (m.x + 0.5) * cell}, ${offsetY + (m.z + 0.5) * cell})`}
            >
              <polygon points="0,-5.8 5.2,0 0,5.8 -5.2,0" fill={fill} stroke="#ffffff" strokeWidth={1.1} />
            </g>
          );
        })}

        {/* Player directional chevron */}
        <g transform={`translate(${px}, ${pz}) rotate(${-deg})`}>
          <polygon points="0,5.2 -4.0,-3.6 0,-1.8 4.0,-3.6" fill="#fbbf24" stroke="#141414" strokeWidth={0.8} />
        </g>
      </svg>
    </div>
  );
}
