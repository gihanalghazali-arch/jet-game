import { useEffect, useRef, useState } from 'react';
import { Camera, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { JetTitleLockup } from './components/JetHudIcons';
import { JetRadar } from './components/JetRadar';
import { JetGameEngine } from './jet/engine';
import { JET_MAPS, JET_SKINS, type JetHudSnapshot } from './jet/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<JetGameEngine | null>(null);
  const [hud, setHud] = useState<JetHudSnapshot | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new JetGameEngine(el, (snap) => setHud(snap));
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const panelBg = { backgroundColor: 'rgba(9, 15, 24, 0.78)' };
  const modalBg = { backgroundColor: 'rgba(9, 15, 24, 0.94)' };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b1018]">
      {/* Isolated WebGL canvas host */}
      <div ref={mountRef} className="w-full h-full touch-none" />

      {/* Fallback hit flash when post-processing is skipped (software WebGL) */}
      {hud?.hitFlash && hud.hitFlash.opacity > 0.01 && (
        <div
          className="pointer-events-none fixed inset-0 z-15"
          style={{ backgroundColor: hud.hitFlash.color, opacity: hud.hitFlash.opacity }}
        />
      )}

      {/* WebGL Context Lost Notice */}
      {hud?.contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-6 text-center" style={modalBg}>
          <div className="max-w-sm rounded-xl border border-[#38bdf8]/40 p-6">
            <h2 className="font-display text-xl text-[#e0f2fe]">Graphics Reset Needed</h2>
            <p className="mt-2 text-sm text-[#cbd5e1]/80">
              Your browser interrupted the 3D display. Reload or wait a moment for it to resume.
            </p>
          </div>
        </div>
      )}

      {/* TITLE SCREEN */}
      {hud?.phase === 'title' && (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-between px-4 py-6 sm:px-6 sm:py-8"
          style={{
            background:
              'linear-gradient(180deg, rgba(8,14,22,0.68) 0%, rgba(8,14,22,0.06) 44%, rgba(8,14,22,0.82) 100%)',
          }}
        >
          <div className="flex flex-col items-center text-center pt-1 sm:pt-3">
            <JetTitleLockup />
            {hud.bestScore > 0 && (
              <p className="mt-1 text-xs font-mono-num tracking-wide text-[#bae6fd]/90">
                Best Score {hud.bestScore}
              </p>
            )}
          </div>

          <div className="pointer-events-auto flex w-full max-w-3xl flex-col items-center gap-3 pb-1">
            {/* Biome & Free Livery Selectors */}
            <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-[#38bdf8]/28 p-2.5" style={panelBg}>
                <div className="mb-1.5 flex items-baseline justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7dd3fc]">
                    Airspace
                  </span>
                  <span className="text-[10px] font-mono-num text-[#cbd5e1]/70">
                    {JET_MAPS.length} Regions
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {JET_MAPS.map((m) => {
                    const selected = hud.mapId === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => engineRef.current?.selectMap(m.id)}
                        className="rounded-md border px-2 py-1.5 text-left transition-colors cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'rgba(56,189,248,0.16)' : 'rgba(255,255,255,0.03)',
                          borderColor: selected ? m.accentCss : 'rgba(255,255,255,0.12)',
                        }}
                      >
                        <div className="truncate text-[11px] font-semibold text-[#f1f5f9]">{m.name}</div>
                        <div
                          className="mt-1 h-1 w-full rounded-full"
                          style={{ backgroundColor: m.accentCss, opacity: selected ? 1 : 0.45 }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-lg border border-[#38bdf8]/28 p-2.5" style={panelBg}>
                <div className="mb-1.5 flex items-baseline justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7dd3fc]">
                    Free Liveries
                  </span>
                  <span className="text-[10px] text-[#2dd4bf]">All Unlocked</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {JET_SKINS.map((s) => {
                    const selected = hud.skinId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => engineRef.current?.setSkin(s.id)}
                        className="flex items-center gap-2 rounded-md border px-2 py-1 text-left transition-colors cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'rgba(56,189,248,0.16)' : 'rgba(255,255,255,0.03)',
                          borderColor: selected ? s.swatchPlasma : 'rgba(255,255,255,0.12)',
                        }}
                      >
                        <span
                          className="h-4 w-4 shrink-0 rounded-sm border border-white/25"
                          style={{
                            background: `linear-gradient(135deg, ${s.swatchPrimary} 40%, ${s.swatchAccent} 75%, ${s.swatchPlasma} 100%)`,
                          }}
                        />
                        <span className="truncate text-[11px] font-semibold text-[#f1f5f9]">{s.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.startGame(hud.mapId)}
                className="inline-flex items-center gap-2.5 rounded-lg bg-[#0ea5e9] px-8 py-3 text-sm font-bold tracking-wider text-[#06101a] shadow-xl transition-transform duration-150 hover:bg-[#38bdf8] active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                Launch Sortie
              </button>
            </div>

            <p className="text-[11px] text-[#e2e8f0]/80 text-center tracking-wide">
              Mouse/WASD Fly · Click/Space Cannon · F/Right-Click Missile · Shift Boost · C Flares · V Cam
            </p>
          </div>
        </div>
      )}

      {/* ACTIVE PLAYING FIGHTER HUD */}
      {hud?.phase === 'playing' && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {/* Projected Target Lock Brackets */}
          {hud.targets.map((t) => {
            if (!t.inFront) return null;
            const color =
              t.kind === 'ring'
                ? '#38bdf8'
                : t.locked
                  ? '#ef4444'
                  : t.locking
                    ? '#fde047'
                    : t.kind === 'tower'
                      ? '#f59e0b'
                      : '#f87171';
            return (
              <div
                key={t.id}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${t.sx * 100}%`, top: `${t.sy * 100}%` }}
              >
                <div
                  className="relative flex items-center justify-center"
                  style={{
                    width: t.kind === 'ring' ? 32 : t.locked ? 44 : 30,
                    height: t.kind === 'ring' ? 32 : t.locked ? 44 : 30,
                    border: `1.6px ${t.locked ? 'solid' : 'dashed'} ${color}`,
                    borderRadius: t.kind === 'ring' ? '9999px' : '2px',
                    transform: t.locked ? 'rotate(45deg)' : undefined,
                  }}
                />
                <div
                  className="mt-1 text-center font-mono-num text-[10px] font-semibold whitespace-nowrap"
                  style={{ color }}
                >
                  {t.locked ? 'LOCK ' : ''}{t.dist}m
                </div>
              </div>
            );
          })}

          {/* Center Gunsight Reticle + Horizon Roll Lines */}
          <div
            className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ transform: `translate(-50%, -50%) rotate(${-hud.rollDeg * 0.6}deg)` }}
          >
            <svg width="110" height="72" viewBox="0 0 110 72" aria-hidden="true">
              <circle cx="55" cy="36" r="14" fill="none" stroke="rgba(186,230,253,0.75)" strokeWidth="1.2" />
              <circle cx="55" cy="36" r="1.8" fill="#38bdf8" />
              <line x1="12" y1="36" x2="34" y2="36" stroke="rgba(186,230,253,0.58)" strokeWidth="1.2" />
              <line x1="76" y1="36" x2="98" y2="36" stroke="rgba(186,230,253,0.58)" strokeWidth="1.2" />
            </svg>
          </div>

          {/* Slim Perimeter HUD */}
          <div className="absolute inset-0 flex flex-col justify-between p-3.5 sm:p-5">
            {/* Top Row */}
            <div className="flex items-start justify-between gap-3">
              {/* Top-Left: Wave / Score / Enemies */}
              <div className="rounded-lg border border-[#38bdf8]/30 px-3.5 py-2 shadow-md" style={panelBg}>
                <div className="flex items-baseline gap-2.5 text-xs text-[#cbd5e1]/80 whitespace-nowrap">
                  <span className="font-semibold text-[#7dd3fc]">Wave {hud.wave}</span>
                  <span>·</span>
                  <span className="font-mono-num text-[#f8fafc]">{hud.enemiesRemaining} Hostiles</span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-3">
                  <span className="font-mono-num text-xl font-semibold text-white">{hud.score}</span>
                  <span className="font-mono-num text-[11px] text-[#94a3b8]">Best {hud.bestScore}</span>
                </div>
              </div>

              {/* Top-Center: Heading + Alerts */}
              <div className="flex flex-col items-center gap-1.5">
                <div
                  className="rounded-md border border-[#38bdf8]/28 px-3.5 py-1 font-mono-num text-xs font-semibold text-[#bae6fd] whitespace-nowrap"
                  style={panelBg}
                >
                  HDG {String(hud.headingDeg).padStart(3, '0')}° · {hud.mapName}
                </div>
                {hud.incomingMissile && (
                  <div
                    className="rounded border border-[#ef4444] px-3 py-0.5 text-xs font-bold tracking-wider text-[#fecaca] whitespace-nowrap"
                    style={{ backgroundColor: 'rgba(127, 29, 29, 0.88)' }}
                  >
                    MISSILE INCOMING · PRESS C
                  </div>
                )}
                {!hud.incomingMissile && hud.terrainWarning && (
                  <div
                    className="rounded border border-[#f59e0b] px-3 py-0.5 text-xs font-bold tracking-wider text-[#fef3c7] whitespace-nowrap"
                    style={{ backgroundColor: 'rgba(120, 53, 15, 0.85)' }}
                  >
                    PULL UP
                  </div>
                )}
                {!hud.incomingMissile && !hud.terrainWarning && hud.hasLock && (
                  <div
                    className="rounded border border-[#ef4444]/85 px-3 py-0.5 text-xs font-bold tracking-wider text-[#fca5a5] whitespace-nowrap"
                    style={panelBg}
                  >
                    MISSILE LOCKED · PRESS F
                  </div>
                )}
              </div>

              {/* Top-Right: Controls */}
              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleCameraMode()}
                  aria-label="Toggle camera"
                  title="Camera Chase / Cockpit (V)"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#38bdf8]/30 text-[#e0f2fe] hover:border-[#38bdf8] cursor-pointer"
                  style={panelBg}
                >
                  <Camera className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleMute()}
                  aria-label={hud.muted ? 'Unmute' : 'Mute'}
                  title="Mute (M)"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#38bdf8]/30 text-[#e0f2fe] hover:border-[#38bdf8] cursor-pointer"
                  style={panelBg}
                >
                  {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.togglePause()}
                  aria-label="Pause"
                  title="Pause (Esc)"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#38bdf8]/30 text-[#e0f2fe] hover:border-[#38bdf8] cursor-pointer"
                  style={panelBg}
                >
                  <Pause className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Toast Notification */}
            {hud.toast && (
              <div className="pointer-events-none absolute left-1/2 bottom-24 -translate-x-1/2">
                <div
                  key={hud.toast.id}
                  className="rounded-md border px-3.5 py-1 text-xs font-semibold tracking-wide whitespace-nowrap"
                  style={{
                    backgroundColor: 'rgba(9, 15, 24, 0.88)',
                    borderColor: hud.toast.color,
                    color: hud.toast.color,
                  }}
                >
                  {hud.toast.text}
                </div>
              </div>
            )}

            {/* Slim Speed / Altitude Readouts on Flanks */}
            <div className="pointer-events-none flex items-center justify-between px-1">
              <div className="rounded-md border border-[#38bdf8]/25 px-2.5 py-1.5" style={panelBg}>
                <div className="text-[9px] uppercase tracking-widest text-[#7dd3fc]">SPD</div>
                <div className="font-mono-num text-base font-semibold text-white">{hud.speedKts}</div>
                <div className="font-mono-num text-[10px] text-[#38bdf8]">M {hud.mach.toFixed(2)}</div>
              </div>
              <div className="rounded-md border border-[#38bdf8]/25 px-2.5 py-1.5 text-right" style={panelBg}>
                <div className="text-[9px] uppercase tracking-widest text-[#7dd3fc]">ALT</div>
                <div className="font-mono-num text-base font-semibold text-white">{hud.altitudeFt}</div>
                <div className="font-mono-num text-[10px] text-[#cbd5e1]/75">FT</div>
              </div>
            </div>

            {/* Bottom Row */}
            <div className="flex items-end justify-between gap-3">
              {/* Bottom-Left: Hull / Boost / Missiles / Flares */}
              <div className="rounded-lg border border-[#38bdf8]/30 px-3.5 py-2.5 shadow-md" style={panelBg}>
                <div className="flex items-center gap-1.5">
                  <span className="mr-1 text-[10px] uppercase tracking-wider text-[#94a3b8]">Hull</span>
                  {Array.from({ length: hud.maxHull }).map((_, i) => (
                    <span
                      key={i}
                      className="h-2.5 w-4 rounded-sm"
                      style={{
                        backgroundColor: i < hud.hull ? '#2dd4bf' : 'rgba(255,255,255,0.12)',
                      }}
                    />
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-3 text-[11px] font-mono-num">
                  <span className="text-[#e0f2fe]">MSL <strong className="text-[#38bdf8]">{hud.missiles}</strong></span>
                  <span className="text-[#e0f2fe]">FLR <strong className="text-[#fde047]">{hud.flares}</strong></span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="text-[10px] text-[#94a3b8]">Boost</span>
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full origin-left transition-transform duration-75"
                      style={{
                        transform: `scaleX(${Math.max(0, Math.min(1, hud.boostRatio))})`,
                        backgroundColor: hud.boosting ? '#f59e0b' : '#38bdf8',
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Bottom-Right: Radar + Mobile Touch Controls */}
              <div className="flex flex-col items-end gap-2">
                <div className="hidden sm:block">
                  <JetRadar blips={hud.radarBlips} headingDeg={hud.headingDeg} />
                </div>
                <div className="pointer-events-auto flex md:hidden items-center gap-1.5">
                  <button
                    type="button"
                    onPointerDown={(e) => { e.preventDefault(); engineRef.current?.deployFlares(); }}
                    className="h-11 rounded-md border border-[#fde047]/50 px-2.5 text-[11px] font-bold text-[#fde047]"
                    style={panelBg}
                  >
                    FLR
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => { e.preventDefault(); engineRef.current?.setVirtualBoost(true); }}
                    onPointerUp={() => engineRef.current?.setVirtualBoost(false)}
                    onPointerLeave={() => engineRef.current?.setVirtualBoost(false)}
                    className="h-11 rounded-md border border-[#f59e0b]/50 px-2.5 text-[11px] font-bold text-[#fbbf24]"
                    style={panelBg}
                  >
                    BST
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => { e.preventDefault(); engineRef.current?.fireMissile(); }}
                    className="h-11 rounded-md border border-[#38bdf8]/60 px-3 text-[11px] font-bold text-[#7dd3fc]"
                    style={panelBg}
                  >
                    MSL
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => { e.preventDefault(); engineRef.current?.setVirtualFire(true); }}
                    onPointerUp={() => engineRef.current?.setVirtualFire(false)}
                    onPointerLeave={() => engineRef.current?.setVirtualFire(false)}
                    className="h-11 rounded-md bg-[#0ea5e9] px-3.5 text-[11px] font-bold text-[#06101a]"
                  >
                    FIRE
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAUSE MODAL */}
      {hud?.phase === 'paused' && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center p-6"
          style={{ backgroundColor: 'rgba(6, 11, 18, 0.72)' }}
        >
          <div className="w-full max-w-sm rounded-xl border border-[#38bdf8]/35 p-6 text-center shadow-2xl" style={modalBg}>
            <h2 className="font-display text-2xl font-bold tracking-wider text-[#e0f2fe]">Paused</h2>
            <p className="mt-1 text-xs font-mono-num text-[#94a3b8]">
              {hud.mapName} · Wave {hud.wave} · {hud.score} pts
            </p>

            <div className="mt-4 text-left">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#7dd3fc]">
                Free Liveries
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {JET_SKINS.map((s) => {
                  const selected = hud.skinId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => engineRef.current?.setSkin(s.id)}
                      className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-left cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'rgba(56,189,248,0.16)' : 'rgba(255,255,255,0.03)',
                        borderColor: selected ? s.swatchPlasma : 'rgba(255,255,255,0.12)',
                      }}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-sm border border-white/25"
                        style={{
                          background: `linear-gradient(135deg, ${s.swatchPrimary} 40%, ${s.swatchAccent} 75%, ${s.swatchPlasma} 100%)`,
                        }}
                      />
                      <span className="truncate text-[11px] font-medium text-[#f1f5f9]">{s.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="w-full rounded-lg bg-[#0ea5e9] py-2.5 text-sm font-bold text-[#06101a] hover:bg-[#38bdf8] cursor-pointer"
              >
                Resume Sortie
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.startGame(hud.mapId)}
                className="w-full rounded-lg border border-white/15 py-2.5 text-sm font-medium text-[#f1f5f9] hover:bg-white/5 cursor-pointer"
              >
                Restart
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className="w-full rounded-lg border border-white/10 py-2.5 text-sm font-medium text-[#cbd5e1]/80 hover:bg-white/5 cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER MODAL */}
      {hud?.phase === 'gameover' && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center p-6"
          style={{ backgroundColor: 'rgba(18, 8, 10, 0.78)' }}
        >
          <div className="w-full max-w-sm rounded-xl border border-[#ef4444]/45 p-6 text-center shadow-2xl" style={modalBg}>
            <p className="text-xs uppercase tracking-widest text-[#cbd5e1]/70">{hud.mapName}</p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-wider text-[#f87171]">Aircraft Down</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 border-y border-white/10 py-4 text-left text-xs">
              <div>
                <div className="text-[#94a3b8]">Score</div>
                <div className="font-mono-num text-lg font-semibold text-white">{hud.score}</div>
              </div>
              <div>
                <div className="text-[#94a3b8]">Best Score</div>
                <div className="font-mono-num text-lg font-semibold text-[#38bdf8]">{hud.bestScore}</div>
              </div>
              <div>
                <div className="text-[#94a3b8]">Kills</div>
                <div className="font-mono-num text-base font-semibold text-[#fbbf24]">{hud.kills}</div>
              </div>
              <div>
                <div className="text-[#94a3b8]">Wave Reached</div>
                <div className="font-mono-num text-base font-semibold text-white">{hud.wave}</div>
              </div>
            </div>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.startGame(hud.mapId)}
                className="w-full rounded-lg bg-[#0ea5e9] py-2.5 text-sm font-bold text-[#06101a] hover:bg-[#38bdf8] cursor-pointer"
              >
                Relaunch
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className="w-full rounded-lg border border-white/12 py-2.5 text-sm font-medium text-[#cbd5e1]/80 hover:bg-white/5 cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
