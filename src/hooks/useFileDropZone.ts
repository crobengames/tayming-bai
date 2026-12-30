import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { hasDraggedFiles, pickDroppedFile, type MediaDropKind } from "../utils/fileDrop";

interface UseFileDropZoneOptions {
  kind: MediaDropKind;
  disabled?: boolean;
  onFile: (file: File) => void;
  onError?: (message: string) => void;
}

export interface FileDropZoneBindings {
  isDragOver: boolean;
  dropProps: {
    onDragEnter: (e: DragEvent<HTMLElement>) => void;
    onDragOver: (e: DragEvent<HTMLElement>) => void;
    onDragLeave: (e: DragEvent<HTMLElement>) => void;
    onDrop: (e: DragEvent<HTMLElement>) => void;
  };
}

/**
 * Reusable HTML5 file drop-zone hook for MediaPanel cards.
 * Uses a drag-depth counter to avoid flicker over nested children and ignores non-file drags.
 */
export function useFileDropZone({
  kind,
  disabled = false,
  onFile,
  onError,
}: UseFileDropZoneOptions): FileDropZoneBindings {
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const optsRef = useRef({ kind, disabled, onFile, onError });
  optsRef.current = { kind, disabled, onFile, onError };

  const resetDrag = useCallback(() => {
    dragDepthRef.current = 0;
    setIsDragOver(false);
  }, []);

  useEffect(() => {
    if (disabled) {
      resetDrag();
    }
  }, [disabled, resetDrag]);

  // Safety net: clear highlight if a drag ends or drops elsewhere
  useEffect(() => {
    if (!isDragOver) return;
    window.addEventListener("drop", resetDrag);
    window.addEventListener("dragend", resetDrag);
    return () => {
      window.removeEventListener("drop", resetDrag);
      window.removeEventListener("dragend", resetDrag);
    };
  }, [isDragOver, resetDrag]);

  const onDragEnter = useCallback((e: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (!optsRef.current.disabled) {
      setIsDragOver(true);
    }
  }, []);

  const onDragOver = useCallback((e: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = optsRef.current.disabled ? "none" : "copy";
    if (!optsRef.current.disabled) {
      setIsDragOver(true);
    }
  }, []);

  const onDragLeave = useCallback((e: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  }, []);

  const onDrop = useCallback((e: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    const { kind: currentKind, disabled: isDisabled, onFile: handleFile, onError: handleError } =
      optsRef.current;
    if (isDisabled) return;

    const result = pickDroppedFile(e.dataTransfer.files, currentKind);
    if (result.status === "ok") {
      handleFile(result.file);
    } else if (result.status === "invalid") {
      handleError?.(result.error);
    }
  }, []);

  return {
    isDragOver,
    dropProps: {
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
    },
  };
}

/**
 * Prevents the browser or Electron window from navigating away when a user drops a file
 * outside an active drop zone. Uses bubble-phase listeners so card drop zones handle valid drops first.
 */
export function useWindowFileDropGuard(): void {
  useEffect(() => {
    const handleDragOver = (e: globalThis.DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "none";
      }
    };

    const handleDrop = (e: globalThis.DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
    };

    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("drop", handleDrop);
    return () => {
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("drop", handleDrop);
    };
  }, []);
}
