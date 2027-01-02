import { useCallback } from "react";
import {
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_END_CARD_SEED_TEXT,
  DEFAULT_TITLE_CARD_CONFIG,
  cloneCardSubtextStyle,
  cloneCharBackgroundConfig,
  normalizeTitleCardText,
  resolveCardSubtextStyle,
  resolveCardSubtexts,
  stripMp4Extension,
  type EndCardConfig,
  type LyricsStyleConfig,
  type TitleCardConfig,
  type TitleCardText,
} from "../shared/types";
import { updateActiveAspectView, type AspectViewSnapshot } from "../shared/aspectViews";
import {
  END_CARD_CONTINUOUS_KEYS,
  TITLE_CARD_CONTINUOUS_KEYS,
  TITLE_CARD_TEXT_CONTINUOUS_KEYS,
  getPatchCoalesceKey,
} from "../utils/editorHelpers";
import type { CommitOptions, EditorSnapshot } from "./useEditorHistory";
import type { CardBoundsPatch } from "./useStageDrag";

interface UseCardActionsParams {
  defaultArtist: string;
  commitEditor: (
    updater: (prev: EditorSnapshot) => EditorSnapshot,
    options?: CommitOptions
  ) => void;
  commitActiveView: (
    updater: (prevView: AspectViewSnapshot) => AspectViewSnapshot,
    options?: CommitOptions
  ) => void;
}

function buildLyricsMatchedCardPatch(ls: LyricsStyleConfig) {
  return {
    fontFamily: ls.fontFamily,
    monochromeEmoji: ls.monochromeEmoji !== false,
    align: ls.align,
    titleBold: ls.bold,
    titleColor: ls.textColor,
    titleColorMode: ls.textColorMode,
    titleGradientColors: [...ls.textGradientColors],
    titleGradientDirection: ls.textGradientDirection,
    subtextColor: ls.textColor,
    outlineColor: ls.outlineColor,
    outlineWidth: ls.outlineWidth,
    shadowColor: ls.shadowColor,
    shadowDepth: ls.shadowDepth,
    boxEnabled: ls.boxEnabled,
    boxColor: ls.boxColor,
    boxOpacity: ls.boxOpacity,
  };
}

function fillCardTextFromSongInfo(
  prev: EditorSnapshot,
  currentText: TitleCardText,
  defaultArtist: string
): TitleCardText {
  const nextTitle =
    (prev.exportConfig.title ?? "").trim() || stripMp4Extension(prev.exportConfig.outputName);
  const nextSubtext = (prev.exportConfig.artist ?? "").trim() || defaultArtist.trim();
  const prevSubs = resolveCardSubtexts(currentText);
  const nextSubs = nextSubtext
    ? [{ id: prevSubs[0]?.id ?? "sub_0", text: nextSubtext }, ...prevSubs.slice(1)]
    : prevSubs.slice(1);
  return {
    title: nextTitle,
    subtext: nextSubs[0]?.text ?? "",
    subtexts: nextSubs,
  };
}

/**
 * Parameterized state actions for both Title Card and End Card overlays,
 * replacing ~350 lines of duplicated card callbacks in App.tsx.
 */
export function useCardActions({
  defaultArtist,
  commitEditor,
  commitActiveView,
}: UseCardActionsParams) {
  const seedTitleCardTextIfEmpty = useCallback(
    (prev: EditorSnapshot): TitleCardText => {
      const existingSubs = resolveCardSubtexts(prev.titleCardText);
      if (prev.titleCardText.title.trim() || existingSubs.some((s) => s.text.trim())) {
        return prev.titleCardText;
      }
      const fallbackTitle =
        (prev.exportConfig.title ?? "").trim() || stripMp4Extension(prev.exportConfig.outputName);
      const fallbackArtist = (prev.exportConfig.artist ?? "").trim() || defaultArtist.trim();
      return normalizeTitleCardText({ title: fallbackTitle, subtext: fallbackArtist });
    },
    [defaultArtist]
  );

  const seedEndCardTextIfEmpty = useCallback((prev: EditorSnapshot): TitleCardText => {
    const existingSubs = resolveCardSubtexts(prev.endCardText);
    if (prev.endCardText.title.trim() || existingSubs.some((s) => s.text.trim())) {
      return prev.endCardText;
    }
    return normalizeTitleCardText({ ...DEFAULT_END_CARD_SEED_TEXT });
  }, []);

  const handleChangeTitleCard = useCallback(
    (patch: Partial<TitleCardConfig>) => {
      commitEditor(
        (prev) => ({
          ...prev,
          titleCardText:
            patch.enabled === true ? seedTitleCardTextIfEmpty(prev) : prev.titleCardText,
          views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
            ...prevView,
            titleCard: { ...prevView.titleCard, ...patch },
          })),
        }),
        { coalesceKey: getPatchCoalesceKey("titleCard", patch, TITLE_CARD_CONTINUOUS_KEYS) }
      );
    },
    [commitEditor, seedTitleCardTextIfEmpty]
  );

  const handleChangeEndCard = useCallback(
    (patch: Partial<EndCardConfig>) => {
      commitEditor(
        (prev) => ({
          ...prev,
          endCardText: patch.enabled === true ? seedEndCardTextIfEmpty(prev) : prev.endCardText,
          views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
            ...prevView,
            endCard: { ...prevView.endCard, ...patch },
          })),
        }),
        { coalesceKey: getPatchCoalesceKey("endCard", patch, END_CARD_CONTINUOUS_KEYS) }
      );
    },
    [commitEditor, seedEndCardTextIfEmpty]
  );

  const handleChangeTitleCardText = useCallback(
    (patch: Partial<TitleCardText>) =>
      commitEditor(
        (prev) => ({ ...prev, titleCardText: { ...prev.titleCardText, ...patch } }),
        {
          coalesceKey: getPatchCoalesceKey("titleCardText", patch, TITLE_CARD_TEXT_CONTINUOUS_KEYS),
        }
      ),
    [commitEditor]
  );

  const handleChangeEndCardText = useCallback(
    (patch: Partial<TitleCardText>) =>
      commitEditor(
        (prev) => ({ ...prev, endCardText: { ...prev.endCardText, ...patch } }),
        {
          coalesceKey: getPatchCoalesceKey("endCardText", patch, TITLE_CARD_TEXT_CONTINUOUS_KEYS),
        }
      ),
    [commitEditor]
  );

  const handleFillTitleFromSongInfo = useCallback(() => {
    commitEditor((prev) => ({
      ...prev,
      titleCardText: fillCardTextFromSongInfo(prev, prev.titleCardText, defaultArtist),
    }));
  }, [commitEditor, defaultArtist]);

  const handleFillEndFromSongInfo = useCallback(() => {
    commitEditor((prev) => ({
      ...prev,
      endCardText: fillCardTextFromSongInfo(prev, prev.endCardText, defaultArtist),
    }));
  }, [commitEditor, defaultArtist]);

  const handleMatchTitleToLyricsStyle = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      titleCard: { ...prevView.titleCard, ...buildLyricsMatchedCardPatch(prevView.style) },
    }));
  }, [commitActiveView]);

  const handleMatchEndToLyricsStyle = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      endCard: { ...prevView.endCard, ...buildLyricsMatchedCardPatch(prevView.style) },
    }));
  }, [commitActiveView]);

  const handleMatchEndToTitleCardStyle = useCallback(() => {
    commitActiveView((prevView) => {
      const tc = prevView.titleCard;
      return {
        ...prevView,
        endCard: {
          ...prevView.endCard,
          x: tc.x,
          y: tc.y,
          maxWidthPct: tc.maxWidthPct,
          boxHeightMode: tc.boxHeightMode,
          boxHeightPct: tc.boxHeightPct,
          verticalAlign: tc.verticalAlign,
          align: tc.align,
          fontFamily: tc.fontFamily,
          monochromeEmoji: tc.monochromeEmoji !== false,
          titleFontSizePx: tc.titleFontSizePx,
          titleBold: tc.titleBold,
          titleColor: tc.titleColor,
          titleColorMode: tc.titleColorMode,
          titleGradientColors: [...tc.titleGradientColors],
          titleGradientDirection: tc.titleGradientDirection,
          titleLetterSpacingPx: tc.titleLetterSpacingPx,
          titleLineHeightMult: tc.titleLineHeightMult,
          subtextFontSizePx: tc.subtextFontSizePx,
          subtextBold: tc.subtextBold,
          subtextColor: tc.subtextColor,
          subtextOpacity: tc.subtextOpacity,
          subtextGapPx: tc.subtextGapPx,
          outlineColor: tc.outlineColor,
          outlineWidth: tc.outlineWidth,
          shadowColor: tc.shadowColor,
          shadowDepth: tc.shadowDepth,
          boxEnabled: tc.boxEnabled,
          boxColor: tc.boxColor,
          boxOpacity: tc.boxOpacity,
          transitionEffect: tc.transitionEffect,
          transitionMs: tc.transitionMs,
          transitionOptions: tc.transitionOptions ? { ...tc.transitionOptions } : undefined,
          idleEffect: tc.idleEffect ? { ...tc.idleEffect } : undefined,
          charBackground: tc.charBackground
            ? cloneCharBackgroundConfig(tc.charBackground)
            : undefined,
          subtextEntryOrder: tc.subtextEntryOrder,
          subtextSequenceGapMs: tc.subtextSequenceGapMs,
          subtextStyles: (tc.subtextStyles ?? []).map(cloneCardSubtextStyle),
        },
      };
    });
  }, [commitActiveView]);

  const handleResetTitleCard = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      titleCard: {
        ...DEFAULT_TITLE_CARD_CONFIG,
        titleGradientColors: [...DEFAULT_TITLE_CARD_CONFIG.titleGradientColors],
        enabled: prevView.titleCard.enabled,
      },
    }));
  }, [commitActiveView]);

  const handleResetEndCard = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      endCard: {
        ...DEFAULT_END_CARD_CONFIG,
        titleGradientColors: [...DEFAULT_END_CARD_CONFIG.titleGradientColors],
        enabled: prevView.endCard.enabled,
      },
    }));
  }, [commitActiveView]);

  const handleChangeTitleCardPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({ ...prevView, titleCard: { ...prevView.titleCard, x, y } })),
    [commitActiveView]
  );

  const handleChangeEndCardPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({ ...prevView, endCard: { ...prevView.endCard, x, y } })),
    [commitActiveView]
  );

  const handleResizeTitleCardBounds = useCallback(
    (patch: CardBoundsPatch) =>
      commitActiveView((prevView) => ({
        ...prevView,
        titleCard: { ...prevView.titleCard, ...patch },
      })),
    [commitActiveView]
  );

  const handleResizeEndCardBounds = useCallback(
    (patch: CardBoundsPatch) =>
      commitActiveView((prevView) => ({
        ...prevView,
        endCard: { ...prevView.endCard, ...patch },
      })),
    [commitActiveView]
  );

  const moveCardSubtext = useCallback(
    (cardKey: "titleCard" | "endCard", subtextId: string, freeX: number, freeY: number) =>
      commitEditor((prev) => {
        const textObj = cardKey === "titleCard" ? prev.titleCardText : prev.endCardText;
        const subs = resolveCardSubtexts(textObj);
        return {
          ...prev,
          views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => {
            const cardCfg = prevView[cardKey];
            const nextStyles = subs.map((item, idx) => {
              const st = resolveCardSubtextStyle(cardCfg, item.id, idx);
              return item.id === subtextId ? { ...st, freeX, freeY } : st;
            });
            return {
              ...prevView,
              [cardKey]: { ...cardCfg, subtextStyles: nextStyles },
            };
          }),
        };
      }),
    [commitEditor]
  );

  const handleMoveTitleCardSubtext = useCallback(
    (subtextId: string, freeX: number, freeY: number) =>
      moveCardSubtext("titleCard", subtextId, freeX, freeY),
    [moveCardSubtext]
  );

  const handleMoveEndCardSubtext = useCallback(
    (subtextId: string, freeX: number, freeY: number) =>
      moveCardSubtext("endCard", subtextId, freeX, freeY),
    [moveCardSubtext]
  );

  const handleToggleTitleCardVisible = useCallback(() => {
    commitEditor((prev) => {
      const nextEnabled = !prev.views[prev.exportConfig.aspectRatio].titleCard.enabled;
      return {
        ...prev,
        titleCardText: nextEnabled ? seedTitleCardTextIfEmpty(prev) : prev.titleCardText,
        views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
          ...prevView,
          titleCard: { ...prevView.titleCard, enabled: nextEnabled },
        })),
      };
    });
  }, [commitEditor, seedTitleCardTextIfEmpty]);

  const handleToggleEndCardVisible = useCallback(() => {
    commitEditor((prev) => {
      const nextEnabled = !prev.views[prev.exportConfig.aspectRatio].endCard.enabled;
      return {
        ...prev,
        endCardText: nextEnabled ? seedEndCardTextIfEmpty(prev) : prev.endCardText,
        views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
          ...prevView,
          endCard: { ...prevView.endCard, enabled: nextEnabled },
        })),
      };
    });
  }, [commitEditor, seedEndCardTextIfEmpty]);

  return {
    handleChangeTitleCard,
    handleChangeEndCard,
    handleChangeTitleCardText,
    handleChangeEndCardText,
    handleFillTitleFromSongInfo,
    handleFillEndFromSongInfo,
    handleMatchTitleToLyricsStyle,
    handleMatchEndToLyricsStyle,
    handleMatchEndToTitleCardStyle,
    handleResetTitleCard,
    handleResetEndCard,
    handleChangeTitleCardPos,
    handleChangeEndCardPos,
    handleResizeTitleCardBounds,
    handleResizeEndCardBounds,
    handleMoveTitleCardSubtext,
    handleMoveEndCardSubtext,
    handleToggleTitleCardVisible,
    handleToggleEndCardVisible,
  };
}
