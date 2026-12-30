import type { CSSProperties, ReactNode } from "react";
import {
  COLOR_EMOJI_FONT_STACK,
  MONOCHROME_EMOJI_FONT_FAMILY,
  containsEmoji,
  splitEmojiRuns,
  toMonochromeEmojiText,
} from "../../shared/emoji";

interface StyledTextContentProps {
  text: string;
  monochromeEmoji: boolean;
  boxStyle?: CSSProperties;
  gradientCss?: string;
  textShadow?: string;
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

export function StyledTextContent({
  text,
  monochromeEmoji,
  boxStyle,
  gradientCss,
  textShadow,
}: StyledTextContentProps) {
  const hasEmoji = containsEmoji(text);

  if (!gradientCss) {
    return (
      <span style={boxStyle} className="inline-block max-w-full whitespace-pre-line">
        {hasEmoji ? renderSegmentedRuns(text, monochromeEmoji, "normal") : text}
      </span>
    );
  }

  const hasColorEmojiOverlay = hasEmoji && !monochromeEmoji;

  return (
    <span style={boxStyle} className="inline-block max-w-full whitespace-pre-line">
      <span className="relative inline-block max-w-full whitespace-pre-line">
        {/* Layer 1: Outline & drop shadow silhouette (covers both text and emoji) */}
        <span
          aria-hidden="true"
          className="whitespace-pre-line"
          style={{
            color: "transparent",
            textShadow: textShadow || "none",
          }}
        >
          {hasEmoji ? renderSegmentedRuns(text, monochromeEmoji, "normal") : text}
        </span>

        {/* Layer 2: Linear gradient fill (in color-emoji mode, emoji runs stay hidden here) */}
        <span
          className="pointer-events-none absolute inset-0 whitespace-pre-line"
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
            className="pointer-events-none absolute inset-0 whitespace-pre-line"
            style={{ textShadow: "none" }}
          >
            {renderSegmentedRuns(text, false, "only-color-emoji")}
          </span>
        )}
      </span>
    </span>
  );
}
