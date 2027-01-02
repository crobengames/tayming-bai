import { useCallback, type RefObject } from "react";
import {
  addBackgroundClip,
  applyParticleEffectDefaults,
  findSplittableClipAtTime,
  normalizeLayerOrder,
  normalizeParticlesConfig,
  removeBackgroundClip,
  resolveBackgroundClips,
  setBackgroundClipDuration,
  splitBackgroundClipAtTime,
  syncBackgroundFromClips,
  updateBackgroundClip,
  type AspectRatio,
  type BackgroundClip,
  type BackgroundConfig,
  type ExportConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticleEffectType,
  type ParticlesConfig,
  type VisualizerConfig,
} from "../shared/types";
import {
  copyAspectView,
  resetAspectViewToDefaults,
  switchActiveAspectView,
  type AspectViewSnapshot,
} from "../shared/aspectViews";
import type { FadeConfigPatch, TrimRangePatch } from "../shared/waveform";
import {
  BG_CONTINUOUS_KEYS,
  EXPORT_CONTINUOUS_KEYS,
  LOGO_CONTINUOUS_KEYS,
  PARTICLES_CONTINUOUS_KEYS,
  STYLE_CONTINUOUS_KEYS,
  VIZ_CONTINUOUS_KEYS,
  getCuesCoalesceKey,
  getPatchCoalesceKey,
  patchExportConfig,
} from "../utils/editorHelpers";
import { DEFAULT_DRAFT } from "./useProjectDraft";
import type { CommitOptions, EditorSnapshot } from "./useEditorHistory";

interface UseEditorActionsParams {
  editorRef: RefObject<EditorSnapshot>;
  isExportRunning: boolean;
  commitEditor: (
    updater: (prev: EditorSnapshot) => EditorSnapshot,
    options?: CommitOptions
  ) => void;
  replaceEditorPresent: (updater: (prev: EditorSnapshot) => EditorSnapshot) => void;
  commitActiveView: (
    updater: (prevView: AspectViewSnapshot) => AspectViewSnapshot,
    options?: CommitOptions
  ) => void;
  clearPendingOverwrite: () => void;
  stopClipPreview: () => void;
}

/**
 * Grouped, referentially stable editor mutations for background, particles, logo,
 * lyrics, visualizer, aspect views, cues, export config, and layer visibility/order.
 */
export function useEditorActions({
  editorRef,
  isExportRunning,
  commitEditor,
  replaceEditorPresent,
  commitActiveView,
  clearPendingOverwrite,
  stopClipPreview,
}: UseEditorActionsParams) {
  const handleSelectAspectRatio = useCallback(
    (targetRatio: AspectRatio) => {
      if (isExportRunning) return;
      if (targetRatio === editorRef.current.exportConfig.aspectRatio) return;
      clearPendingOverwrite();
      replaceEditorPresent((prev) => ({
        ...prev,
        exportConfig: { ...prev.exportConfig, aspectRatio: targetRatio },
        views: switchActiveAspectView(prev.views, prev.exportConfig.aspectRatio, targetRatio),
      }));
    },
    [clearPendingOverwrite, editorRef, isExportRunning, replaceEditorPresent]
  );

  const handleCopyViewFrom = useCallback(
    (sourceRatio: AspectRatio) => {
      if (sourceRatio === editorRef.current.exportConfig.aspectRatio) return;
      commitEditor((prev) => ({
        ...prev,
        views: copyAspectView(prev.views, sourceRatio, prev.exportConfig.aspectRatio),
      }));
    },
    [commitEditor, editorRef]
  );

  const handleResetActiveView = useCallback(() => {
    commitEditor((prev) => ({
      ...prev,
      views: resetAspectViewToDefaults(prev.views, prev.exportConfig.aspectRatio),
    }));
  }, [commitEditor]);

  const handleChangeBackground = useCallback(
    (patch: Partial<BackgroundConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, background: { ...prevView.background, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("bg", patch, BG_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleChangeBgClips = useCallback(
    (nextClips: BackgroundClip[], masterDurationSec?: number) =>
      commitActiveView((prevView) => {
        const synced = syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec);
        const firstId = synced.imageAssetId;
        const nextPrimaryAsset = firstId
          ? prevView.bgAssets?.[firstId] ??
            (prevView.bgAsset?.id === firstId ? prevView.bgAsset : null)
          : null;
        return {
          ...prevView,
          bgAsset: nextPrimaryAsset,
          background: synced,
        };
      }),
    [commitActiveView]
  );

  const handleUpdateBgClip = useCallback(
    (clipId: string, patch: Partial<BackgroundClip>, masterDurationSec: number) =>
      commitActiveView(
        (prevView) => {
          const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
          const nextClips = updateBackgroundClip(currentClips, clipId, patch);
          const synced = syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec);
          const firstId = synced.imageAssetId;
          const nextPrimaryAsset = firstId
            ? prevView.bgAssets?.[firstId] ??
              (prevView.bgAsset?.id === firstId ? prevView.bgAsset : null)
            : null;
          return {
            ...prevView,
            bgAsset: nextPrimaryAsset,
            background: synced,
          };
        },
        {
          coalesceKey: getPatchCoalesceKey(
            `bgclip:${clipId}`,
            patch as Partial<BackgroundConfig>,
            BG_CONTINUOUS_KEYS
          ),
        }
      ),
    [commitActiveView]
  );

  const handleAddBgColorClip = useCallback(
    (color: string, insertAtSec: number, masterDurationSec: number): string => {
      let addedId = "";
      commitActiveView((prevView) => {
        const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
        const { clips: nextClips, addedClipId } = addBackgroundClip(
          currentClips,
          { mode: "color", color, imageAssetId: undefined },
          masterDurationSec,
          insertAtSec
        );
        addedId = addedClipId;
        return {
          ...prevView,
          background: syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec),
        };
      });
      return addedId;
    },
    [commitActiveView]
  );

  const handleSplitBgClipAtTime = useCallback(
    (splitSec: number, masterDurationSec: number): string | null => {
      let createdId: string | null = null;
      commitActiveView((prevView) => {
        const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
        const host = findSplittableClipAtTime(currentClips, splitSec);
        if (!host) return prevView;
        const { clips: nextClips, newClipId } = splitBackgroundClipAtTime(
          currentClips,
          host.id,
          splitSec
        );
        if (!newClipId) return prevView;
        createdId = newClipId;
        return {
          ...prevView,
          background: syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec),
        };
      });
      return createdId;
    },
    [commitActiveView]
  );

  const handleSetBgClipDuration = useCallback(
    (clipId: string, durationSec: number, masterDurationSec: number) =>
      commitActiveView(
        (prevView) => {
          const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
          const nextClips = setBackgroundClipDuration(
            currentClips,
            clipId,
            durationSec,
            masterDurationSec
          );
          return {
            ...prevView,
            background: syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec),
          };
        },
        { coalesceKey: `bgclip-dur:${clipId}` }
      ),
    [commitActiveView]
  );

  const handleDeleteBgClip = useCallback(
    (clipId: string, masterDurationSec: number) =>
      commitActiveView((prevView) => {
        const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
        const nextClips = removeBackgroundClip(currentClips, clipId, masterDurationSec);
        const synced = syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec);
        const firstId = synced.imageAssetId;
        const nextPrimaryAsset = firstId
          ? prevView.bgAssets?.[firstId] ??
            (prevView.bgAsset?.id === firstId ? prevView.bgAsset : null)
          : null;
        return {
          ...prevView,
          bgAsset: nextPrimaryAsset,
          background: synced,
        };
      }),
    [commitActiveView]
  );

  const handleRemoveBgClipImage = useCallback(
    (clipId: string, masterDurationSec: number) =>
      handleUpdateBgClip(clipId, { mode: "color", imageAssetId: undefined }, masterDurationSec),
    [handleUpdateBgClip]
  );

  const handleChangeParticles = useCallback(
    (patch: Partial<ParticlesConfig>) =>
      commitActiveView(
        (prevView) => ({
          ...prevView,
          particles: normalizeParticlesConfig({ ...prevView.particles, ...patch }),
        }),
        { coalesceKey: getPatchCoalesceKey("particles", patch, PARTICLES_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleSelectParticleEffect = useCallback(
    (effect: ParticleEffectType) =>
      commitActiveView((prevView) => ({
        ...prevView,
        particles: applyParticleEffectDefaults(prevView.particles, effect),
      })),
    [commitActiveView]
  );

  const handleResetParticles = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        particles: applyParticleEffectDefaults(prevView.particles, prevView.particles.effect),
      })),
    [commitActiveView]
  );

  const handleChangeLogo = useCallback(
    (patch: Partial<LogoConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, logo: { ...prevView.logo, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("logo", patch, LOGO_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleChangeStyle = useCallback(
    (patch: Partial<LyricsStyleConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, style: { ...prevView.style, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("style", patch, STYLE_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleChangeVisualizer = useCallback(
    (patch: Partial<VisualizerConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, visualizer: { ...prevView.visualizer, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("viz", patch, VIZ_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  // Scoped resets: Lyrics and Visualizer reset independently (preserving current enabled state)
  const handleResetLyricsStyle = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        style: {
          ...DEFAULT_DRAFT.style,
          enabled: prevView.style.enabled,
        },
      })),
    [commitActiveView]
  );

  const handleResetVisualizer = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        visualizer: {
          ...DEFAULT_DRAFT.visualizer,
          enabled: prevView.visualizer.enabled,
        },
      })),
    [commitActiveView]
  );

  const handleChangeLanguage = useCallback(
    (code: string) => commitEditor((prev) => ({ ...prev, languageCode: code })),
    [commitEditor]
  );

  const handleChangeCustomLanguage = useCallback(
    (value: string) =>
      commitEditor((prev) => ({ ...prev, customLanguage: value }), {
        coalesceKey: "customLanguage",
      }),
    [commitEditor]
  );

  const handleChangePastedLyrics = useCallback(
    (value: string) =>
      commitEditor((prev) => ({ ...prev, pastedLyrics: value }), {
        coalesceKey: "pastedLyrics",
      }),
    [commitEditor]
  );

  const handleChangeCues = useCallback(
    (nextCues: LyricCue[]) =>
      commitEditor((prev) => ({ ...prev, cues: nextCues }), {
        coalesceKey: getCuesCoalesceKey(editorRef.current.cues, nextCues),
      }),
    [commitEditor, editorRef]
  );

  const handleChangeExport = useCallback(
    (patch: Partial<ExportConfig>) => {
      clearPendingOverwrite();
      if (patch.trimStartSec !== undefined || patch.trimEndSec !== undefined) {
        stopClipPreview();
      }
      commitEditor(
        (prev) => ({
          ...prev,
          exportConfig: patchExportConfig(prev.exportConfig, patch),
        }),
        { coalesceKey: getPatchCoalesceKey("export", patch, EXPORT_CONTINUOUS_KEYS) }
      );
    },
    [clearPendingOverwrite, commitEditor, stopClipPreview]
  );

  const handleChangeTrimRange = useCallback(
    (patch: TrimRangePatch) => handleChangeExport(patch),
    [handleChangeExport]
  );

  const handleChangeFade = useCallback(
    (patch: FadeConfigPatch) => handleChangeExport(patch),
    [handleChangeExport]
  );

  const handleChangeOffset = useCallback(
    (ms: number) =>
      commitEditor(
        (prev) => ({ ...prev, exportConfig: { ...prev.exportConfig, offsetMs: ms } }),
        { coalesceKey: "export:offsetMs" }
      ),
    [commitEditor]
  );

  const handleChangeLogoPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({ ...prevView, logo: { ...prevView.logo, x, y } })),
    [commitActiveView]
  );

  const handleChangeLyricsPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({ ...prevView, style: { ...prevView.style, x, y } })),
    [commitActiveView]
  );

  const handleChangeVisualizerPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({
        ...prevView,
        visualizer: { ...prevView.visualizer, x, y },
      })),
    [commitActiveView]
  );

  const handleChangeLayerOrder = useCallback(
    (nextOrder: OverlayLayerId[]) => {
      const normalized = normalizeLayerOrder(nextOrder);
      commitActiveView((prevView) => ({
        ...prevView,
        layerOrder: normalized,
      }));
    },
    [commitActiveView]
  );

  const handleToggleBgVisible = useCallback(() => {
    const cur = editorRef.current;
    if (!cur.views[cur.exportConfig.aspectRatio].bgAsset) return;
    commitActiveView((prevView) => {
      const currentlyVisible =
        prevView.background.mode === "image" && prevView.background.imageVisible !== false;
      return {
        ...prevView,
        background: currentlyVisible
          ? { ...prevView.background, imageVisible: false }
          : { ...prevView.background, mode: "image", imageVisible: true },
      };
    });
  }, [commitActiveView, editorRef]);

  const handleToggleParticlesVisible = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        particles: { ...prevView.particles, enabled: !prevView.particles.enabled },
      })),
    [commitActiveView]
  );

  const handleToggleLogoVisible = useCallback(() => {
    const cur = editorRef.current;
    if (!cur.views[cur.exportConfig.aspectRatio].logoAsset) return;
    commitActiveView((prevView) => ({
      ...prevView,
      logo: { ...prevView.logo, enabled: !prevView.logo.enabled },
    }));
  }, [commitActiveView, editorRef]);

  const handleToggleVisualizerVisible = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        visualizer: { ...prevView.visualizer, enabled: !prevView.visualizer.enabled },
      })),
    [commitActiveView]
  );

  const handleToggleLyricsVisible = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        style: { ...prevView.style, enabled: prevView.style.enabled === false },
      })),
    [commitActiveView]
  );

  return {
    handleSelectAspectRatio,
    handleCopyViewFrom,
    handleResetActiveView,
    handleChangeBackground,
    handleChangeBgClips,
    handleUpdateBgClip,
    handleAddBgColorClip,
    handleSplitBgClipAtTime,
    handleSetBgClipDuration,
    handleDeleteBgClip,
    handleRemoveBgClipImage,
    handleChangeParticles,
    handleSelectParticleEffect,
    handleResetParticles,
    handleChangeLogo,
    handleChangeStyle,
    handleChangeVisualizer,
    handleResetLyricsStyle,
    handleResetVisualizer,
    handleChangeLanguage,
    handleChangeCustomLanguage,
    handleChangePastedLyrics,
    handleChangeCues,
    handleChangeExport,
    handleChangeTrimRange,
    handleChangeFade,
    handleChangeOffset,
    handleChangeLogoPos,
    handleChangeLyricsPos,
    handleChangeVisualizerPos,
    handleChangeLayerOrder,
    handleToggleBgVisible,
    handleToggleParticlesVisible,
    handleToggleLogoVisible,
    handleToggleVisualizerVisible,
    handleToggleLyricsVisible,
  };
}
