import { useEffect, useState } from "react";
import { Folder, FolderOpen, Loader2, RotateCcw } from "lucide-react";

interface FolderLocationBarProps {
  label: string;
  currentDir: string;
  defaultDir: string;
  defaultShortLabel: string;
  recentDirs: string[];
  placeholder: string;
  isBrowsing: boolean;
  disabled?: boolean;
  variant?: "modal" | "card";
  onChangeDir: (dir: string) => void;
  onBrowseDir: () => void;
  onResetDir: () => void;
}

export function FolderLocationBar({
  label,
  currentDir,
  defaultDir,
  defaultShortLabel,
  recentDirs,
  placeholder,
  isBrowsing,
  disabled = false,
  variant = "modal",
  onChangeDir,
  onBrowseDir,
  onResetDir,
}: FolderLocationBarProps) {
  const [dirInput, setDirInput] = useState(currentDir);

  useEffect(() => {
    setDirInput(currentDir);
  }, [currentDir]);

  const isCustomDir =
    Boolean(currentDir && defaultDir) &&
    currentDir.toLowerCase() !== defaultDir.toLowerCase();
  const dirChanged = dirInput.trim() !== "" && dirInput.trim() !== currentDir;
  const isCard = variant === "card";

  return (
    <div
      className={
        isCard
          ? "space-y-2 rounded-lg border border-[#434343] bg-[#1d1d1d] p-2.5"
          : "space-y-2 border-b border-[#434343] bg-[#1a1a1a] px-4 py-3 text-xs"
      }
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          <Folder className="h-3.5 w-3.5 text-[#FF6600]" />
          <span>{label}</span>
        </div>
        {isCustomDir && !disabled && (
          <button
            type="button"
            onClick={onResetDir}
            className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
            title={`Reset to default ${defaultShortLabel} folder`}
          >
            <RotateCcw className="h-3 w-3" />
            {isCard ? "Default" : "Use Default"}
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          disabled={disabled}
          value={dirInput}
          onChange={(e) => setDirInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && dirChanged && !disabled) {
              e.preventDefault();
              onChangeDir(dirInput.trim());
            }
          }}
          placeholder={placeholder}
          className={`min-w-0 flex-1 rounded border border-[#434343] bg-[#141414] ${
            isCard ? "px-2" : "px-2.5"
          } py-1.5 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none disabled:opacity-60`}
        />
        {dirChanged && !disabled && (
          <button
            type="button"
            onClick={() => onChangeDir(dirInput.trim())}
            className={`shrink-0 rounded bg-[#3771C8] ${
              isCard ? "px-2" : "px-2.5"
            } py-1.5 text-[11px] font-semibold text-white hover:bg-[#2f62b0]`}
          >
            Apply
          </button>
        )}
        <button
          type="button"
          disabled={disabled || isBrowsing}
          onClick={onBrowseDir}
          className={`flex shrink-0 items-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] ${
            isCard ? "px-2" : "px-2.5"
          } py-1.5 text-[11px] font-medium text-neutral-100 hover:border-[#3771C8] hover:text-white disabled:opacity-50`}
          title="Choose folder in File Explorer"
        >
          {isBrowsing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <FolderOpen className="h-3.5 w-3.5" />
          )}
          <span>{isCard ? "Browse" : "Browse..."}</span>
        </button>
      </div>

      {recentDirs.length > 1 && !disabled && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-[10px] text-neutral-500">Recent:</span>
          {recentDirs.map((dir) => {
            const isCurrent = dir.toLowerCase() === currentDir.toLowerCase();
            const isDef = dir.toLowerCase() === defaultDir.toLowerCase();
            const shortName = isDef
              ? `Default (${defaultShortLabel})`
              : dir.split(/[\\/]/).filter(Boolean).slice(-2).join("\\") || dir;
            return (
              <button
                key={dir}
                type="button"
                disabled={isCurrent}
                onClick={() => onChangeDir(dir)}
                title={dir}
                className={`${
                  isCard ? "max-w-[155px]" : "max-w-[180px]"
                } truncate rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                  isCurrent
                    ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200"
                    : "border-[#383838] bg-[#222] text-neutral-400 hover:border-[#555] hover:text-neutral-200"
                }`}
              >
                {shortName}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
