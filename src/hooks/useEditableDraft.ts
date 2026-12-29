import { useEffect, useState } from "react";

/**
 * Shared input draft hook for controlled numeric/time/hex boxes that allow free typing
 * while focused and commit/reset cleanly on Enter, Blur, or Escape.
 */
export function useEditableDraft<T>(params: {
  value: T;
  format: (value: T) => string;
  parse: (text: string) => T | null;
  onCommit: (next: T) => void;
}) {
  const { value, format, parse, onCommit } = params;
  const formatted = format(value);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(formatted);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setDraft(formatted);
      setHasError(false);
    }
  }, [formatted, isEditing]);

  const startEditing = () => {
    setIsEditing(true);
    setDraft(formatted);
    setHasError(false);
  };

  const commit = (): boolean => {
    setIsEditing(false);
    const parsed = parse(draft);
    if (parsed !== null) {
      setHasError(false);
      onCommit(parsed);
      setDraft(format(parsed));
      return true;
    }
    setDraft(formatted);
    setHasError(true);
    return false;
  };

  const cancel = () => {
    setIsEditing(false);
    setDraft(formatted);
    setHasError(false);
  };

  return {
    text: isEditing ? draft : formatted,
    isEditing,
    hasError,
    setDraft: (next: string) => {
      setDraft(next);
      if (hasError) setHasError(false);
    },
    startEditing,
    commit,
    cancel,
  };
}
