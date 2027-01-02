import { useCallback, useState } from "react";
import {
  addBackgroundClip,
  insertBackgroundClipsAtTime,
  resolveBackgroundClips,
  syncBackgroundFromClips,
  updateBackgroundClip,
  type MediaAsset,
} from "../shared/types";
import type { AspectViewSnapshot } from "../shared/aspectViews";
import { errorMessage } from "../api/client";
import { uploadMediaFile } from "../api/mediaApi";
import { patchExportConfig } from "../utils/editorHelpers";
import type { CommitOptions, EditorSnapshot } from "./useEditorHistory";

interface UseMediaUploadsParams {
  commitEditor: (
    updater: (prev: EditorSnapshot) => EditorSnapshot,
    options?: CommitOptions
  ) => void;
  commitActiveView: (
    updater: (prevView: AspectViewSnapshot) => AspectViewSnapshot,
    options?: CommitOptions
  ) => void;
  resetPlayback: (durationSec?: number) => void;
  setIsLengthLocked: (locked: boolean) => void;
  setLyricsStatusMessage: (msg: string) => void;
  onError: (msg: string) => void;
}

/**
 * Manages audio, background image, logo, and character cutout image uploads & removals.
 */
export function useMediaUploads({
  commitEditor,
  commitActiveView,
  resetPlayback,
  setIsLengthLocked,
  setLyricsStatusMessage,
  onError,
}: UseMediaUploadsParams) {
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);

  const handleUploadAudio = useCallback(
    async (file: File) => {
      setIsUploadingAudio(true);
      onError("");
      try {
        const asset = await uploadMediaFile(file, "audio");
        setIsLengthLocked(false);
        resetPlayback(asset.durationSec || 0);
        const cleanName = file.name.replace(/\.[^.]+$/, "");
        commitEditor((prev) => ({
          ...prev,
          audioAsset: asset,
          exportConfig: patchExportConfig(prev.exportConfig, {
            outputName: cleanName || "tayming-bai-video",
            trimStartSec: undefined,
            trimEndSec: undefined,
            audioStartSec: undefined,
            masterDurationSec: undefined,
          }),
        }));
        setLyricsStatusMessage(
          "Audio loaded. Paste lyrics to time or auto-generate from audio."
        );
      } catch (err) {
        onError(errorMessage(err, "Audio upload failed."));
      } finally {
        setIsUploadingAudio(false);
      }
    },
    [commitEditor, onError, resetPlayback, setIsLengthLocked, setLyricsStatusMessage]
  );

  const handleRemoveAudio = useCallback(() => {
    setIsLengthLocked(false);
    resetPlayback(0);
    // Keep uploaded file on disk for the session so Undo can restore it cleanly
    commitEditor((prev) => {
      if (!prev.audioAsset) return prev;
      return {
        ...prev,
        audioAsset: null,
        exportConfig: patchExportConfig(prev.exportConfig, {
          trimStartSec: undefined,
          trimEndSec: undefined,
          audioStartSec: undefined,
          masterDurationSec: undefined,
        }),
      };
    });
    setLyricsStatusMessage("");
  }, [commitEditor, resetPlayback, setIsLengthLocked, setLyricsStatusMessage]);

  const handleUploadBg = useCallback(
    async (file: File) => {
      setIsUploadingBg(true);
      onError("");
      try {
        const asset = await uploadMediaFile(file, "image");
        commitActiveView((prevView) => ({
          ...prevView,
          bgAsset: asset,
          bgAssets: { ...(prevView.bgAssets ?? {}), [asset.id]: asset },
          background: {
            ...prevView.background,
            mode: "image",
            imageVisible: true,
            imageAssetId: asset.id,
          },
        }));
      } catch (err) {
        onError(errorMessage(err, "Background upload failed."));
      } finally {
        setIsUploadingBg(false);
      }
    },
    [commitActiveView, onError]
  );

  const handleRemoveBg = useCallback(() => {
    // Keep uploaded file on disk for the session so Undo can restore it cleanly
    commitActiveView((prevView) => ({
      ...prevView,
      bgAsset: null,
      background: { ...prevView.background, mode: "color", imageAssetId: undefined },
    }));
  }, [commitActiveView]);

  const handleAddBgImageClip = useCallback(
    async (
      file: File,
      insertAtSec: number,
      masterDurationSec: number
    ): Promise<string | null> => {
      setIsUploadingBg(true);
      onError("");
      try {
        const asset = await uploadMediaFile(file, "image");
        let addedId: string | null = null;
        commitActiveView((prevView) => {
          const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
          const { clips: nextClips, addedClipId } = addBackgroundClip(
            currentClips,
            { mode: "image", imageVisible: true, imageAssetId: asset.id },
            masterDurationSec,
            insertAtSec
          );
          addedId = addedClipId;
          const synced = syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec);
          const nextBgAssets = { ...(prevView.bgAssets ?? {}), [asset.id]: asset };
          const primaryAsset = synced.imageAssetId
            ? nextBgAssets[synced.imageAssetId] ?? prevView.bgAsset
            : prevView.bgAsset;
          return {
            ...prevView,
            bgAsset: primaryAsset,
            bgAssets: nextBgAssets,
            background: synced,
          };
        });
        return addedId;
      } catch (err) {
        onError(errorMessage(err, "Background clip upload failed."));
        return null;
      } finally {
        setIsUploadingBg(false);
      }
    },
    [commitActiveView, onError]
  );

  const handleDropBgImageClips = useCallback(
    async (
      files: File[],
      dropTimeSec: number,
      masterDurationSec: number
    ): Promise<string | null> => {
      if (files.length === 0) return null;
      setIsUploadingBg(true);
      try {
        const uploadedAssets: MediaAsset[] = [];
        for (const file of files) {
          try {
            const asset = await uploadMediaFile(file, "image");
            uploadedAssets.push(asset);
          } catch (err) {
            onError(errorMessage(err, `Failed to upload "${file.name}".`));
          }
        }
        if (uploadedAssets.length === 0) return null;

        let firstAddedId: string | null = null;
        commitActiveView((prevView) => {
          const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
          const overridesList = uploadedAssets.map((asset) => ({
            mode: "image" as const,
            imageVisible: true,
            imageAssetId: asset.id,
          }));
          const { clips: nextClips, addedClipIds } = insertBackgroundClipsAtTime(
            currentClips,
            overridesList,
            masterDurationSec,
            dropTimeSec
          );
          firstAddedId = addedClipIds[0] ?? null;
          const synced = syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec);
          const nextBgAssets = { ...(prevView.bgAssets ?? {}) };
          for (const asset of uploadedAssets) {
            nextBgAssets[asset.id] = asset;
          }
          const primaryAsset = synced.imageAssetId
            ? nextBgAssets[synced.imageAssetId] ?? prevView.bgAsset
            : prevView.bgAsset;
          return {
            ...prevView,
            bgAsset: primaryAsset,
            bgAssets: nextBgAssets,
            background: synced,
          };
        });
        return firstAddedId;
      } finally {
        setIsUploadingBg(false);
      }
    },
    [commitActiveView, onError]
  );

  const handleReplaceBgClipImage = useCallback(
    async (clipId: string, file: File, masterDurationSec: number) => {
      setIsUploadingBg(true);
      onError("");
      try {
        const asset = await uploadMediaFile(file, "image");
        commitActiveView((prevView) => {
          const currentClips = resolveBackgroundClips(prevView.background, masterDurationSec);
          const nextClips = updateBackgroundClip(currentClips, clipId, {
            mode: "image",
            imageVisible: true,
            imageAssetId: asset.id,
          });
          const synced = syncBackgroundFromClips(prevView.background, nextClips, masterDurationSec);
          const nextBgAssets = { ...(prevView.bgAssets ?? {}), [asset.id]: asset };
          const primaryAsset = synced.imageAssetId
            ? nextBgAssets[synced.imageAssetId] ?? prevView.bgAsset
            : prevView.bgAsset;
          return {
            ...prevView,
            bgAsset: primaryAsset,
            bgAssets: nextBgAssets,
            background: synced,
          };
        });
      } catch (err) {
        onError(errorMessage(err, "Background image upload failed."));
      } finally {
        setIsUploadingBg(false);
      }
    },
    [commitActiveView, onError]
  );

  const handleUploadLogo = useCallback(
    async (file: File) => {
      setIsUploadingLogo(true);
      onError("");
      try {
        const asset = await uploadMediaFile(file, "logo");
        commitActiveView((prevView) => ({
          ...prevView,
          logoAsset: asset,
          logo: { ...prevView.logo, enabled: true, assetId: asset.id },
        }));
      } catch (err) {
        onError(errorMessage(err, "Logo upload failed."));
      } finally {
        setIsUploadingLogo(false);
      }
    },
    [commitActiveView, onError]
  );

  const handleRemoveLogo = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      logoAsset: null,
      logo: { ...prevView.logo, enabled: false, assetId: undefined },
    }));
  }, [commitActiveView]);

  const handleUploadCharBgImages = useCallback(
    async (files: File[]): Promise<MediaAsset[]> => {
      if (files.length === 0) return [];
      onError("");
      const uploaded: MediaAsset[] = [];
      for (const file of files) {
        try {
          const asset = await uploadMediaFile(file, "char-bg");
          uploaded.push(asset);
        } catch (err) {
          onError(errorMessage(err, `Failed to upload cutout image "${file.name}".`));
        }
      }
      if (uploaded.length > 0) {
        commitActiveView((prevView) => {
          const nextMap: Record<string, MediaAsset> = { ...(prevView.charBgAssets ?? {}) };
          for (const a of uploaded) nextMap[a.id] = a;
          return { ...prevView, charBgAssets: nextMap };
        });
      }
      return uploaded;
    },
    [commitActiveView, onError]
  );

  return {
    isUploadingAudio,
    isUploadingBg,
    isUploadingLogo,
    handleUploadAudio,
    handleRemoveAudio,
    handleUploadBg,
    handleRemoveBg,
    handleAddBgImageClip,
    handleDropBgImageClips,
    handleReplaceBgClipImage,
    handleUploadLogo,
    handleRemoveLogo,
    handleUploadCharBgImages,
  };
}
