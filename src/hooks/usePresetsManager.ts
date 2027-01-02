import { useCallback, useRef, useState } from "react";
import type {
  LoadedPresetResponse,
  PresetApplyOptions,
  PresetsListResponse,
  PresetSummary,
  SavePresetPayload,
} from "../shared/types";
import { applyPresetToState, DEFAULT_PRESET_APPLY_OPTIONS } from "../shared/presets";
import { createInitialAspectViewsSnapshot } from "../shared/aspectViews";
import { errorMessage } from "../api/client";
import {
  browsePresetsDirRequest,
  changePresetsDirRequest,
  deletePresetRequest,
  duplicatePresetRequest,
  fetchPresetById,
  fetchPresetsList,
  renamePresetRequest,
  savePresetRequest,
  setDefaultPresetRequest,
} from "../api/presetsApi";
import { serializeViewsForSave } from "../utils/editorHelpers";
import type { EditorSnapshot } from "./useEditorHistory";
import { DEFAULT_DRAFT } from "./useProjectDraft";

interface UsePresetsManagerParams {
  getEditor: () => EditorSnapshot;
  getTargetDurationSec?: () => number | undefined;
  commitEditor: (updater: (prev: EditorSnapshot) => EditorSnapshot) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function usePresetsManager(params: UsePresetsManagerParams) {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetsFocusSave, setPresetsFocusSave] = useState(false);
  const [savedPresets, setSavedPresets] = useState<PresetSummary[]>([]);
  const [defaultPresetId, setDefaultPresetId] = useState<string | null>(null);
  const [presetsDir, setPresetsDir] = useState("");
  const [defaultPresetsDir, setDefaultPresetsDir] = useState("");
  const [recentPresetDirs, setRecentPresetDirs] = useState<string[]>([]);
  const [isLoadingPresets, setIsLoadingPresets] = useState(false);
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [isApplyingPresetId, setIsApplyingPresetId] = useState<string | null>(null);
  const [isBrowsingPresetsDir, setIsBrowsingPresetsDir] = useState(false);

  const hasLoadedListRef = useRef(false);
  const defaultPresetCacheRef = useRef<{ id: string; loaded: LoadedPresetResponse } | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const invalidateDefaultPresetCache = useCallback((id?: string) => {
    if (!id || defaultPresetCacheRef.current?.id === id) {
      defaultPresetCacheRef.current = null;
    }
  }, []);

  const applyPresetsListResponse = useCallback((data: PresetsListResponse) => {
    hasLoadedListRef.current = true;
    if (Array.isArray(data.presets)) setSavedPresets(data.presets);
    setDefaultPresetId(data.defaultPresetId ?? null);
    if (data.presetsDir) setPresetsDir(data.presetsDir);
    if (data.defaultPresetsDir) setDefaultPresetsDir(data.defaultPresetsDir);
    if (Array.isArray(data.recentDirs)) setRecentPresetDirs(data.recentDirs);
  }, []);

  const refreshPresetsList = useCallback(async () => {
    setIsLoadingPresets(true);
    try {
      const data = await fetchPresetsList();
      applyPresetsListResponse(data);
    } catch (err) {
      paramsRef.current.onError(errorMessage(err, "Failed to load presets."));
    } finally {
      setIsLoadingPresets(false);
    }
  }, [applyPresetsListResponse]);

  const loadDefaultPresetCached = useCallback(
    async (id: string): Promise<LoadedPresetResponse | null> => {
      if (defaultPresetCacheRef.current?.id === id) {
        return defaultPresetCacheRef.current.loaded;
      }
      try {
        const loaded = await fetchPresetById(id);
        defaultPresetCacheRef.current = { id, loaded };
        return loaded;
      } catch {
        return null;
      }
    },
    []
  );

  const handleOpenPresetsModal = useCallback(
    (focusSave = false) => {
      setPresetsFocusSave(focusSave);
      if (!hasLoadedListRef.current) {
        void refreshPresetsList();
      }
      setPresetsOpen(true);
    },
    [refreshPresetsList]
  );

  const handleChangePresetsDir = useCallback(
    async (dir: string | null) => {
      setIsLoadingPresets(true);
      paramsRef.current.onError("");
      try {
        const data = await changePresetsDirRequest(dir);
        invalidateDefaultPresetCache();
        applyPresetsListResponse(data);
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to update presets folder."));
      } finally {
        setIsLoadingPresets(false);
      }
    },
    [applyPresetsListResponse, invalidateDefaultPresetCache]
  );

  const handleBrowsePresetsDir = useCallback(async () => {
    setIsBrowsingPresetsDir(true);
    paramsRef.current.onError("");
    try {
      const data = await browsePresetsDirRequest();
      if (data.error) {
        paramsRef.current.onError(data.error);
      } else if (!data.cancelled) {
        invalidateDefaultPresetCache();
        applyPresetsListResponse(data as PresetsListResponse);
      }
    } catch (err) {
      paramsRef.current.onError(errorMessage(err, "Failed to open folder picker."));
    } finally {
      setIsBrowsingPresetsDir(false);
    }
  }, [applyPresetsListResponse, invalidateDefaultPresetCache]);

  const persistPresetToServer = useCallback(
    async (input: {
      id?: string;
      name: string;
      includeBackgroundImage: boolean;
      includeLogoImage: boolean;
    }) => {
      setIsSavingPreset(true);
      paramsRef.current.onError("");
      try {
        const editor = paramsRef.current.getEditor();
        const payload: SavePresetPayload = {
          name: input.name,
          resolution: editor.exportConfig.resolution,
          aspectRatio: editor.exportConfig.aspectRatio,
          endCardText: editor.endCardText,
          views: serializeViewsForSave(editor.views),
          includeBackgroundImage: input.includeBackgroundImage,
          includeLogoImage: input.includeLogoImage,
        };
        const loaded = await savePresetRequest(payload, input.id);
        invalidateDefaultPresetCache(loaded.preset.id);
        paramsRef.current.onNotice(
          input.id
            ? `Updated preset "${loaded.preset.name}"`
            : `Saved preset "${loaded.preset.name}"`
        );
        void refreshPresetsList();
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to save preset."));
      } finally {
        setIsSavingPreset(false);
      }
    },
    [invalidateDefaultPresetCache, refreshPresetsList]
  );

  const handleApplyPreset = useCallback(
    async (id: string, options: PresetApplyOptions = DEFAULT_PRESET_APPLY_OPTIONS) => {
      setIsApplyingPresetId(id);
      paramsRef.current.onError("");
      try {
        const loaded = await fetchPresetById(id);
        const targetDur = paramsRef.current.getTargetDurationSec?.();
        paramsRef.current.commitEditor((prev) => ({
          ...prev,
          ...applyPresetToState(prev, loaded, options, targetDur),
        }));
        paramsRef.current.onNotice(`Applied "${loaded.preset.name}"`);
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to apply preset."));
      } finally {
        setIsApplyingPresetId(null);
      }
    },
    []
  );

  const handleRenamePreset = useCallback(
    async (id: string, name: string) => {
      paramsRef.current.onError("");
      try {
        const loaded = await renamePresetRequest(id, name);
        invalidateDefaultPresetCache(id);
        paramsRef.current.onNotice(`Renamed preset to "${loaded.preset.name}"`);
        void refreshPresetsList();
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to rename preset."));
      }
    },
    [invalidateDefaultPresetCache, refreshPresetsList]
  );

  const handleDuplicatePreset = useCallback(
    async (id: string) => {
      paramsRef.current.onError("");
      try {
        const loaded = await duplicatePresetRequest(id);
        paramsRef.current.onNotice(`Saved copy "${loaded.preset.name}"`);
        void refreshPresetsList();
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to duplicate preset."));
      }
    },
    [refreshPresetsList]
  );

  const handleDeletePreset = useCallback(
    async (id: string) => {
      paramsRef.current.onError("");
      try {
        await deletePresetRequest(id);
        invalidateDefaultPresetCache(id);
        void refreshPresetsList();
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to delete preset."));
      }
    },
    [invalidateDefaultPresetCache, refreshPresetsList]
  );

  const handleSetDefaultPreset = useCallback(
    async (presetId: string | null) => {
      paramsRef.current.onError("");
      try {
        const list = await setDefaultPresetRequest(presetId);
        invalidateDefaultPresetCache();
        applyPresetsListResponse(list);
        const chosen = list.presets.find((p) => p.id === list.defaultPresetId);
        paramsRef.current.onNotice(
          chosen ? `Default preset: "${chosen.name}"` : "Cleared default preset"
        );
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to update default preset."));
      }
    },
    [applyPresetsListResponse, invalidateDefaultPresetCache]
  );

  const handleResetToFactoryDefaults = useCallback(() => {
    paramsRef.current.commitEditor((prev) => ({
      ...prev,
      exportConfig: {
        ...prev.exportConfig,
        resolution: DEFAULT_DRAFT.exportConfig.resolution,
        aspectRatio: DEFAULT_DRAFT.exportConfig.aspectRatio,
      },
      views: createInitialAspectViewsSnapshot(),
    }));
    paramsRef.current.onNotice("Reset to factory defaults");
  }, []);

  return {
    presetsOpen,
    setPresetsOpen,
    presetsFocusSave,
    savedPresets,
    defaultPresetId,
    presetsDir,
    defaultPresetsDir,
    recentPresetDirs,
    isLoadingPresets,
    isSavingPreset,
    isApplyingPresetId,
    isBrowsingPresetsDir,
    applyPresetsListResponse,
    loadDefaultPresetCached,
    handleOpenPresetsModal,
    handleChangePresetsDir,
    handleBrowsePresetsDir,
    persistPresetToServer,
    handleApplyPreset,
    handleRenamePreset,
    handleDuplicatePreset,
    handleDeletePreset,
    handleSetDefaultPreset,
    handleResetToFactoryDefaults,
  };
}
