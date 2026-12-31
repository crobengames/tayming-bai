import type { CSSProperties, ReactNode } from "react";
import {
  COLOR_EMOJI_FONT_STACK,
  MONOCHROME_EMOJI_FONT_FAMILY,
  containsEmoji,
  splitEmojiRuns,
  toMonochromeEmojiText,
} from "../../shared/emoji";
import type { KaraokeEvaluatedLine } from "../../shared/karaoke";

export interface KaraokeTextRenderProps {
  lines: KaraokeEvaluatedLine[];
  highlightColor: string;
  highlightGradientCss?: string;
}

interface StyledTextContentProps {
  text: string;
  monochromeEmoji: boolean;
  boxStyle?: CSSProperties;
  gradientCss?: string;
  textShadow?: string;
  karaoke?: KaraokeTextRenderProps;
  /** Keep explicit wrapped lines strictly single-line (`whitespace-pre`) to prevent extra CSS soft-wrapping */
  preserveExplicitLines?: boolean;
}

const MONO_EMOJI_STYLE: CSSProperties = {
  fontFamily: `"${MONOCHROME_EMOJI_FONT_FAMILY}", sans-serif`,
};

const COLOR_EMOJI_STYLE: CSSProperties = {
  fontFamily: COLOR_EMOJI_FONT_STACK,
  fontWeight: 400,
};

function renderSegmentedRuns(
  text: string,
  monochromeEmoji: boolean,
  mode: "normal" | "hide-emoji" | "only-color-emoji"
): ReactNode {
  const segments = splitEmojiRuns(text);
  return segments.map((seg, idx) => {
    if (!seg.isEmoji) {
      if (mode === "only-color-emoji") {
        return (
          <span key={idx} style={{ visibility: "hidden" }}>
            {seg.text}
          </span>
        );
      }
      return <span key={idx}>{seg.text}</span>;
    }

    if (monochromeEmoji) {
      return (
        <span key={idx} style={MONO_EMOJI_STYLE}>
          {toMonochromeEmojiText(seg.text)}
        </span>
      );
    }

    if (mode === "hide-emoji") {
      return (
        <span key={idx} style={{ ...COLOR_EMOJI_STYLE, visibility: "hidden" }}>
          {seg.text}
        </span>
      );
    }

    if (mode === "only-color-emoji") {
      return (
        <span
          key={idx}
          style={{
            ...COLOR_EMOJI_STYLE,
            color: "#ffffff",
            WebkitTextFillColor: "initial",
            textShadow: "none",
          }}
        >
          {seg.text}
        </span>
      );
    }

    return (
      <span key={idx} style={COLOR_EMOJI_STYLE}>
        {seg.text}
      </span>
    );
  });
}

function renderLineText(
  text: string,
  monochromeEmoji: boolean,
  mode: "normal" | "hide-emoji" | "only-color-emoji"
): ReactNode {
  if (!containsEmoji(text)) {
    return mode === "only-color-emoji" ? (
      <span style={{ visibility: "hidden" }}>{text}</span>
    ) : (
      text
    );
  }
  return renderSegmentedRuns(text, monochromeEmoji, mode);
}

export function StyledTextContent({
  text,
  monochromeEmoji,
  boxStyle,
  gradientCss,
  textShadow,
  karaoke,
  preserveExplicitLines = false,
}: StyledTextContentProps) {
  const hasEmoji = containsEmoji(text);
  const wsClass = preserveExplicitLines ? "whitespace-pre" : "whitespace-pre-line";

  // Karaoke color-sweep / step-highlight rendering
  if (karaoke && karaoke.lines.length > 0) {
    const hasColorEmojiOverlay = hasEmoji && !monochromeEmoji;
    const isGradientHighlight = Boolean(karaoke.highlightGradientCss);

    return (
      <span style={boxStyle} className="inline-block max-w-full">
        <span className="relative inline-block max-w-full">
          {/* Layer 1: Base unsung text + crisp outline & drop shadow */}
          <span
            className="block"
            style={{
              textShadow: textShadow || "none",
            }}
          >
            {karaoke.lines.map((line) => (
              <span key={line.lineIndex} className="block whitespace-pre">
                {renderLineText(line.text, monochromeEmoji, "normal")}
              </span>
            ))}
          </span>

          {/* Layer 2: Sung karaoke color fill overlay (solid per-token sweep or gradient line mask) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 block"
            style={{ textShadow: "none" }}
          >
            {karaoke.lines.map((line) => {
              if (isGradientHighlight) {
                const pct = `${(line.sweepFraction * 100).toFixed(2)}%`;
                const maskCss =
                  line.sweepFraction <= 0.001
                    ? "linear-gradient(90deg, transparent 0%, transparent 100%)"
                    : line.sweepFraction >= 0.999
                      ? undefined
                      : `linear-gradient(90deg, #000 0%, #000 ${pct}, transparent ${pct}, transparent 100%)`;

                return (
                  <span
                    key={line.lineIndex}
                    className="block whitespace-pre"
                    style={{
                      backgroundImage: karaoke.highlightGradientCss,
                      WebkitBackgroundClip: "text",
                      backgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                      color: "transparent",
                      WebkitMaskImage: maskCss,
                      maskImage: maskCss,
                    }}
                  >
                    {renderLineText(
                      line.text,
                      monochromeEmoji,
                      hasColorEmojiOverlay ? "hide-emoji" : "normal"
                    )}
                  </span>
                );
              }

              return (
                <span key={line.lineIndex} className="block whitespace-pre">
                  {line.tokens.map((tok, tIdx) => {
                    const content = renderLineText(
                      tok.text,
                      monochromeEmoji,
                      hasColorEmojiOverlay ? "hide-emoji" : "normal"
                    );

                    if (tok.progress <= 0.001) {
                      return (
                        <span key={tIdx} style={{ color: "transparent" }}>
                          {content}
                        </span>
                      );
                    }

                    if (tok.progress >= 0.999) {
                      return (
                        <span key={tIdx} style={{ color: karaoke.highlightColor }}>
                          {content}
                        </span>
                      );
                    }

                    const pct = `${(tok.progress * 100).toFixed(2)}%`;
                    return (
                      <span
                        key={tIdx}
                        style={{
                          backgroundImage: `linear-gradient(90deg, ${karaoke.highlightColor} 0%, ${karaoke.highlightColor} ${pct}, transparent ${pct}, transparent 100%)`,
                          WebkitBackgroundClip: "text",
                          backgroundClip: "text",
                          WebkitTextFillColor: "transparent",
                          color: "transparent",
                        }}
                      >
                        {content}
                      </span>
                    );
                  })}
                </span>
              );
            })}
          </span>

          {/* Layer 3: Native full-color emojis rendered un-tinted above karaoke layers */}
          {hasColorEmojiOverlay && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 block"
              style={{ textShadow: "none" }}
            >
              {karaoke.lines.map((line) => (
                <span key={line.lineIndex} className="block whitespace-pre">
                  {renderLineText(line.text, false, "only-color-emoji")}
                </span>
              ))}
            </span>
          )}
        </span>
      </span>
    );
  }

  if (!gradientCss) {
    return (
      <span style={boxStyle} className={`inline-block max-w-full ${wsClass}`}>
        {hasEmoji ? renderSegmentedRuns(text, monochromeEmoji, "normal") : text}
      </span>
    );
  }

  const hasColorEmojiOverlay = hasEmoji && !monochromeEmoji;

  return (
    <span style={boxStyle} className={`inline-block max-w-full ${wsClass}`}>
      <span className={`relative inline-block max-w-full ${wsClass}`}>
        {/* Layer 1: Outline & drop shadow silhouette (covers both text and emoji) */}
        <span
          aria-hidden="true"
          className={wsClass}
          style={{
            color: "transparent",
            textShadow: textShadow || "none",
          }}
        >
          {hasEmoji ? renderSegmentedRuns(text, monochromeEmoji, "normal") : text}
        </span>

        {/* Layer 2: Linear gradient fill (in color-emoji mode, emoji runs stay hidden here) */}
        <span
          className={`pointer-events-none absolute inset-0 ${wsClass}`}
          style={{
            backgroundImage: gradientCss,
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            WebkitTextFillColor: "transparent",
            color: "transparent",
            textShadow: "none",
          }}
        >
          {hasEmoji
            ? renderSegmentedRuns(
                text,
                monochromeEmoji,
                hasColorEmojiOverlay ? "hide-emoji" : "normal"
              )
            : text}
        </span>

        {/* Layer 3: Native full-color emojis rendered un-tinted above their shadow silhouette */}
        {hasColorEmojiOverlay && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${wsClass}`}
            style={{ textShadow: "none" }}
          >
            {renderSegmentedRuns(text, false, "only-color-emoji")}
          </span>
        )}
      </span>
    </span>
  );
}
