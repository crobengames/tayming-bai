export interface WaveformFadeOverlayProps {
  /** All values are percentage positions in viewport space (may extend slightly outside 0..100 when zoomed) */
  trimStartPct: number;
  trimEndPct: number;
  fadeInEndPct: number;
  fadeOutStartPct: number;
  hasFadeIn: boolean;
  hasFadeOut: boolean;
  /** Optional bottom inset in CSS px (e.g. to stop above the lyric cue lane) */
  bottomInsetPx?: number;
}

/**
 * Renders crisp diagonal fade-in and fade-out ramp curves and shaded attenuation wedges
 * directly over a waveform strip. Uses non-scaling SVG strokes so lines remain sharp at any zoom.
 */
export function WaveformFadeOverlay({
  trimStartPct,
  trimEndPct,
  fadeInEndPct,
  fadeOutStartPct,
  hasFadeIn,
  hasFadeOut,
  bottomInsetPx = 0,
}: WaveformFadeOverlayProps) {
  if (!hasFadeIn && !hasFadeOut) return null;

  const showIn = hasFadeIn && fadeInEndPct > trimStartPct + 0.05;
  const showOut = hasFadeOut && trimEndPct > fadeOutStartPct + 0.05;
  if (!showIn && !showOut) return null;

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        height: bottomInsetPx > 0 ? `calc(100% - ${bottomInsetPx}px)` : "100%",
      }}
      className="pointer-events-none absolute top-0 right-0 left-0 z-[8] w-full"
    >
      {showIn && (
        <>
          <polygon
            points={`${trimStartPct},0 ${fadeInEndPct},0 ${trimStartPct},100`}
            fill="rgba(10, 12, 18, 0.56)"
          />
          <line
            x1={trimStartPct}
            y1={100}
            x2={fadeInEndPct}
            y2={0}
            stroke="rgba(255, 190, 92, 0.92)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </>
      )}

      {showOut && (
        <>
          <polygon
            points={`${fadeOutStartPct},0 ${trimEndPct},0 ${trimEndPct},100`}
            fill="rgba(10, 12, 18, 0.56)"
          />
          <line
            x1={fadeOutStartPct}
            y1={0}
            x2={trimEndPct}
            y2={100}
            stroke="rgba(255, 190, 92, 0.92)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </>
      )}
    </svg>
  );
}
