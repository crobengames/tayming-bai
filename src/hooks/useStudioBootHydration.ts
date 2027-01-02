import { useEffect, useRef } from "react";
import {
  collectViewBgAssetIds,
  collectViewCharBgAssetIds,
  type AppServerConfig,
  type ExportLocationInfo,
  type LoadedPresetResponse,
  type LoadedProjectResponse,
  type MediaAsset,
  type PresetsListResponse,
} from "../shared/types";
import { ASPECT_RATIOS, type AspectViewsSnapshotMap } from "../shared/aspectViews";
import { applyPresetToState, DEFAULT_PRESET_APPLY_OPTIONS } from "../shared/presets";
import { errorMessage } from "../api/client";
import { fetchExportLocation } from "../api/exportApi";
import { fetchMediaMeta, fetchServerConfig } from "../api/mediaApi";
import { fetchPresetsList } from "../api/presetsApi";
import { fetchProjectById } from "../api/projectsApi";
import {
  detectBrowserCapabilities,
  isStaticWebMode,
  type BrowserCapabilities,
} from "../runtime/environment";
import type { EditorSnapshot } from "./useEditorHistory";
import type { ProjectDraft } from "./useProjectDraft";

interface UseStudioBootHydrationParams {
  hadInitialDraft: boolean;
  initialDraft: ProjectDraft;
  resetEditorHistory: (next: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot)) => void;
  setServerConfig: (config: AppServerConfig) => void;
  setBrowserCapabilities: (caps: BrowserCapabilities) => void;
  setIsHydratingMedia: (hydrating: boolean) => void;
  applyExportLocationInfo: (data: ExportLocationInfo) => void;
  applyPresetsListResponse: (data: PresetsListResponse) => void;
  loadDefaultPresetCached: (id: string) => Promise<LoadedPresetResponse | null>;
  markProjectHydrated: (res: LoadedProjectResponse) => void;
  clearActiveProject: () => void;
  setDuration: (durationSec: number) => void;
  onError: (message: string) => void;
}

/**
 * Hydrates server config, browser capabilities, export folder, studio presets
 * (applying default preset on a blank draft), and persisted media/project metadata on mount.
 */
export function useStudioBootHydration({
  hadInitialDraft,
  initialDraft,
  resetEditorHistory,
  setServerConfig,
  setBrowserCapabilities,
  setIsHydratingMedia,
  applyExportLocationInfo,
  applyPresetsListResponse,
  loadDefaultPresetCached,
  markProjectHydrated,
  clearActiveProject,
  setDuration,
  onError,
}: UseStudioBootHydrationParams) {
  const actionsRef = useRef({
    setServerConfig,
    setBrowserCapabilities,
    setIsHydratingMedia,
    applyExportLocationInfo,
    applyPresetsListResponse,
    loadDefaultPresetCached,
    markProjectHydrated,
    clearActiveProject,
    setDuration,
    onError,
  });
  actionsRef.current = {
    setServerConfig,
    setBrowserCapabilities,
    setIsHydratingMedia,
    applyExportLocationInfo,
    applyPresetsListResponse,
    loadDefaultPresetCached,
    markProjectHydrated,
    clearActiveProject,
    setDuration,
    onError,
  };

  useEffect(() => {
    let cancelled = false;

    fetchServerConfig()
      .then((data) => {
        if (!cancelled) actionsRef.current.setServerConfig(data);
      })
      .catch((err) => {
        if (!cancelled) {
          actionsRef.current.onError(
            errorMessage(err, "Cannot reach local backend server on port 3001. Run npm run dev.")
          );
        }
      });

    if (isStaticWebMode()) {
      detectBrowserCapabilities()
        .then((caps) => {
          if (!cancelled) actionsRef.current.setBrowserCapabilities(caps);
        })
        .catch(() => {});
    }

    fetchExportLocation()
      .then((data) => {
        if (!cancelled) actionsRef.current.applyExportLocationInfo(data);
      })
      .catch(() => {});

    fetchPresetsList()
      .then(async (data) => {
        if (cancelled) return;
        actionsRef.current.applyPresetsListResponse(data);
        if (!hadInitialDraft && data.defaultPresetId) {
          const loaded = await actionsRef.current.loadDefaultPresetCached(data.defaultPresetId);
          if (!loaded || cancelled) return;
          resetEditorHistory((prev) => ({
            ...prev,
            ...applyPresetToState(prev, loaded, DEFAULT_PRESET_APPLY_OPTIONS),
          }));
        }
      })
      .catch(() => {});

    const restoreMediaAndProject = async () => {
      try {
        if (!hadInitialDraft) return;

        // Fetch active project first so we skip redundant /meta requests for assets it already returns
        const projectRes = initialDraft.activeProjectId
          ? await fetchProjectById(initialDraft.activeProjectId).catch(() => null)
          : null;
        if (cancelled) return;

        const metaById = new Map<string, MediaAsset>();
        const registerAsset = (asset: MediaAsset | null | undefined) => {
          if (asset?.id) metaById.set(asset.id, asset);
        };
        if (projectRes) {
          registerAsset(projectRes.audioAsset);
          registerAsset(projectRes.bgAsset);
          registerAsset(projectRes.logoAsset);
          if (projectRes.viewAssets) {
            for (const ratio of ASPECT_RATIOS) {
              registerAsset(projectRes.viewAssets[ratio]?.bgAsset);
              for (const bgClipAsset of Object.values(
                projectRes.viewAssets[ratio]?.bgAssets ?? {}
              )) {
                registerAsset(bgClipAsset);
              }
              registerAsset(projectRes.viewAssets[ratio]?.logoAsset);
              for (const cbAsset of Object.values(
                projectRes.viewAssets[ratio]?.charBgAssets ?? {}
              )) {
                registerAsset(cbAsset);
              }
            }
          }
        }

        const missingIds = new Set<string>();
        if (initialDraft.audioAssetId && !metaById.has(initialDraft.audioAssetId)) {
          missingIds.add(initialDraft.audioAssetId);
        }
        for (const ratio of ASPECT_RATIOS) {
          const v = initialDraft.views[ratio];
          for (const bgId of collectViewBgAssetIds(v.background)) {
            if (!metaById.has(bgId)) missingIds.add(bgId);
          }
          if (v.logo.assetId && !metaById.has(v.logo.assetId)) {
            missingIds.add(v.logo.assetId);
          }
          for (const cbId of collectViewCharBgAssetIds(v)) {
            if (!metaById.has(cbId)) missingIds.add(cbId);
          }
        }

        if (missingIds.size > 0) {
          const idList = Array.from(missingIds);
          const fetched = await Promise.all(idList.map((id) => fetchMediaMeta(id)));
          if (cancelled) return;
          idList.forEach((id, idx) => {
            const meta = fetched[idx];
            if (meta) metaById.set(id, meta);
          });
        }

        const restoredAudio =
          (initialDraft.audioAssetId ? metaById.get(initialDraft.audioAssetId) : null) ??
          projectRes?.audioAsset ??
          null;
        if (restoredAudio?.durationSec) {
          actionsRef.current.setDuration(restoredAudio.durationSec);
        }

        resetEditorHistory((prev) => {
          const nextViews = {} as AspectViewsSnapshotMap;
          for (const ratio of ASPECT_RATIOS) {
            const prevView = prev.views[ratio];
            const draftBgId = prevView.background.imageAssetId;
            const draftLogoId = prevView.logo.assetId;
            const projectViewAssets = projectRes?.viewAssets?.[ratio];
            const fallbackProjectBg =
              projectViewAssets?.bgAsset ??
              (ratio === projectRes?.project.exportConfig.aspectRatio ? projectRes.bgAsset : null);
            const fallbackProjectLogo =
              projectViewAssets?.logoAsset ??
              (ratio === projectRes?.project.exportConfig.aspectRatio
                ? projectRes.logoAsset
                : null);

            const restoredBg =
              (draftBgId ? metaById.get(draftBgId) : null) ?? fallbackProjectBg ?? null;
            const restoredLogo =
              (draftLogoId ? metaById.get(draftLogoId) : null) ?? fallbackProjectLogo ?? null;

            const restoredBgAssets: Record<string, MediaAsset> = {
              ...(projectViewAssets?.bgAssets ?? {}),
            };
            if (restoredBg) restoredBgAssets[restoredBg.id] = restoredBg;
            for (const bgId of collectViewBgAssetIds(prevView.background)) {
              const found = metaById.get(bgId);
              if (found) restoredBgAssets[bgId] = found;
            }

            const restoredCharBgAssets: Record<string, MediaAsset> = {
              ...(projectViewAssets?.charBgAssets ?? {}),
            };
            for (const cbId of collectViewCharBgAssetIds(prevView)) {
              const found = metaById.get(cbId);
              if (found) restoredCharBgAssets[cbId] = found;
            }

            const restoredClips = prevView.background.clips?.map((clip) => {
              const hasClipAsset = Boolean(clip.imageAssetId && restoredBgAssets[clip.imageAssetId]);
              return {
                ...clip,
                imageAssetId: hasClipAsset ? clip.imageAssetId : undefined,
                mode: hasClipAsset ? clip.mode : ("color" as const),
              };
            });

            nextViews[ratio] = {
              ...prevView,
              bgAsset: restoredBg,
              bgAssets: restoredBgAssets,
              logoAsset: restoredLogo,
              charBgAssets: restoredCharBgAssets,
              background: restoredBg
                ? {
                    ...prevView.background,
                    imageAssetId: restoredBg.id,
                    ...(restoredClips ? { clips: restoredClips } : {}),
                  }
                : prevView.background.mode === "image"
                  ? {
                      ...prevView.background,
                      mode: "color",
                      imageAssetId: undefined,
                      ...(restoredClips ? { clips: restoredClips } : {}),
                    }
                  : {
                      ...prevView.background,
                      imageAssetId: undefined,
                      ...(restoredClips ? { clips: restoredClips } : {}),
                    },
              logo: restoredLogo
                ? { ...prevView.logo, assetId: restoredLogo.id }
                : { ...prevView.logo, enabled: false, assetId: undefined },
            };
          }

          return {
            ...prev,
            audioAsset: restoredAudio,
            views: nextViews,
          };
        });

        if (projectRes) {
          actionsRef.current.markProjectHydrated(projectRes);
        } else if (initialDraft.activeProjectId) {
          actionsRef.current.clearActiveProject();
        }
      } finally {
        if (!cancelled) actionsRef.current.setIsHydratingMedia(false);
      }
    };

    void restoreMediaAndProject();
    return () => {
      cancelled = true;
    };
  }, [hadInitialDraft, initialDraft, resetEditorHistory]);
}
