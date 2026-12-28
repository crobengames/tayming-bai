import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

export interface FolderPickResult {
  cancelled: boolean;
  path?: string;
  supported: boolean;
  error?: string;
}

export interface SaveFilePickResult {
  cancelled: boolean;
  filePath?: string;
  supported: boolean;
  error?: string;
}

function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

function runPowerShellSta(script: string): Promise<{ code: number | null; stdout: string; stderr: string; error?: string }> {
  return new Promise((resolve) => {
    const proc = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", script], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    proc.on("error", (err) => {
      resolve({ code: null, stdout, stderr, error: err.message });
    });
    proc.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

function runOsascript(script: string): Promise<{ code: number | null; stdout: string; error?: string }> {
  return new Promise((resolve) => {
    const proc = spawn("osascript", ["-e", script], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    proc.on("error", (err) => {
      resolve({ code: null, stdout, error: err.message });
    });
    proc.on("close", (code) => {
      resolve({ code, stdout });
    });
  });
}

/**
 * Opens the native modern OS File Explorer folder picker dialog.
 * On Windows, uses AutoUpgradeEnabled OpenFileDialog (modern Explorer UI) with a topmost owner form
 * so the dialog always opens in the foreground instead of the legacy Win95 FolderBrowserDialog.
 */
export async function pickFolderNative(options: {
  initialDir?: string;
  title?: string;
} = {}): Promise<FolderPickResult> {
  const startDir =
    options.initialDir && existsSync(options.initialDir)
      ? path.resolve(options.initialDir)
      : process.cwd();
  const title = options.title || "Select Folder";

  if (process.platform === "win32") {
    const escapedStart = escapePowerShellSingleQuoted(startDir);
    const escapedTitle = escapePowerShellSingleQuoted(title);

    const psScript = [
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
      "Add-Type -AssemblyName System.Windows.Forms;",
      "Add-Type -AssemblyName System.Drawing;",
      "[System.Windows.Forms.Application]::EnableVisualStyles();",
      "$owner = New-Object System.Windows.Forms.Form;",
      "$owner.TopMost = $true;",
      "$owner.ShowInTaskbar = $false;",
      "$owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None;",
      "$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual;",
      "$owner.Location = New-Object System.Drawing.Point(-32000, -32000);",
      "$owner.Size = New-Object System.Drawing.Size(1, 1);",
      "$owner.Show();",
      "$owner.Activate();",
      "$dialog = New-Object System.Windows.Forms.OpenFileDialog;",
      "$dialog.AutoUpgradeEnabled = $true;",
      `$dialog.Title = '${escapedTitle}';`,
      `$dialog.InitialDirectory = '${escapedStart}';`,
      "$dialog.ValidateNames = $false;",
      "$dialog.CheckFileExists = $false;",
      "$dialog.CheckPathExists = $true;",
      "$dialog.DereferenceLinks = $true;",
      "$dialog.RestoreDirectory = $true;",
      "$dialog.FileName = 'Select Folder';",
      "$dialog.Filter = 'Folders|*.this.directory';",
      "$res = $dialog.ShowDialog($owner);",
      "$owner.Close();",
      "$owner.Dispose();",
      "if ($res -eq [System.Windows.Forms.DialogResult]::OK) {",
      "  $rawPath = $dialog.FileName;",
      "  if ([System.IO.Directory]::Exists($rawPath)) {",
      "    Write-Output $rawPath;",
      "  } else {",
      "    $selected = [System.IO.Path]::GetDirectoryName($rawPath);",
      "    if ([string]::IsNullOrWhiteSpace($selected)) { $selected = $rawPath }",
      "    Write-Output $selected;",
      "  }",
      "}",
    ].join(" ");

    const result = await runPowerShellSta(psScript);
    if (result.error) {
      return { cancelled: true, supported: false, error: result.error };
    }
    const chosen = result.stdout.trim();
    if (result.code !== 0 && !chosen) {
      return { cancelled: true, supported: true, error: result.stderr.trim() || undefined };
    }
    if (!chosen) {
      return { cancelled: true, supported: true };
    }
    return { cancelled: false, supported: true, path: chosen };
  }

  if (process.platform === "darwin") {
    const safeTitle = title.replace(/"/g, '\\"');
    const result = await runOsascript(`POSIX path of (choose folder with prompt "${safeTitle}")`);
    if (result.error) {
      return { cancelled: true, supported: false, error: result.error };
    }
    const chosen = result.stdout.trim();
    if (result.code !== 0 || !chosen) {
      return { cancelled: true, supported: true };
    }
    return { cancelled: false, supported: true, path: chosen };
  }

  return {
    cancelled: true,
    supported: false,
    error: "Native folder picker is not available on this OS. Paste or type a folder path instead.",
  };
}

/**
 * Opens the native modern OS Save File dialog (File Explorer Save As on Windows)
 * with built-in overwrite confirmation.
 */
export async function pickSaveFileNative(options: {
  initialDir?: string;
  defaultFileName?: string;
  title?: string;
  filter?: string;
  defaultExt?: string;
} = {}): Promise<SaveFilePickResult> {
  const startDir =
    options.initialDir && existsSync(options.initialDir)
      ? path.resolve(options.initialDir)
      : process.cwd();
  const title = options.title || "Save Exported MP4 Video";
  const defaultFileName = options.defaultFileName || "tayming-bai-video.mp4";
  const filter = options.filter || "MP4 Video (*.mp4)|*.mp4|All Files (*.*)|*.*";
  const defaultExt = options.defaultExt || "mp4";

  if (process.platform === "win32") {
    const escapedStart = escapePowerShellSingleQuoted(startDir);
    const escapedTitle = escapePowerShellSingleQuoted(title);
    const escapedFile = escapePowerShellSingleQuoted(defaultFileName);
    const escapedFilter = escapePowerShellSingleQuoted(filter);
    const escapedExt = escapePowerShellSingleQuoted(defaultExt);

    const psScript = [
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
      "Add-Type -AssemblyName System.Windows.Forms;",
      "Add-Type -AssemblyName System.Drawing;",
      "[System.Windows.Forms.Application]::EnableVisualStyles();",
      "$owner = New-Object System.Windows.Forms.Form;",
      "$owner.TopMost = $true;",
      "$owner.ShowInTaskbar = $false;",
      "$owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None;",
      "$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual;",
      "$owner.Location = New-Object System.Drawing.Point(-32000, -32000);",
      "$owner.Size = New-Object System.Drawing.Size(1, 1);",
      "$owner.Show();",
      "$owner.Activate();",
      "$dialog = New-Object System.Windows.Forms.SaveFileDialog;",
      "$dialog.AutoUpgradeEnabled = $true;",
      "$dialog.OverwritePrompt = $true;",
      "$dialog.AddExtension = $true;",
      "$dialog.RestoreDirectory = $true;",
      `$dialog.Title = '${escapedTitle}';`,
      `$dialog.InitialDirectory = '${escapedStart}';`,
      `$dialog.FileName = '${escapedFile}';`,
      `$dialog.Filter = '${escapedFilter}';`,
      `$dialog.DefaultExt = '${escapedExt}';`,
      "$res = $dialog.ShowDialog($owner);",
      "$owner.Close();",
      "$owner.Dispose();",
      "if ($res -eq [System.Windows.Forms.DialogResult]::OK) {",
      "  Write-Output $dialog.FileName;",
      "}",
    ].join(" ");

    const result = await runPowerShellSta(psScript);
    if (result.error) {
      return { cancelled: true, supported: false, error: result.error };
    }
    const chosen = result.stdout.trim();
    if (result.code !== 0 && !chosen) {
      return { cancelled: true, supported: true, error: result.stderr.trim() || undefined };
    }
    if (!chosen) {
      return { cancelled: true, supported: true };
    }
    return { cancelled: false, supported: true, filePath: chosen };
  }

  if (process.platform === "darwin") {
    const safeTitle = title.replace(/"/g, '\\"');
    const safeName = defaultFileName.replace(/"/g, '\\"');
    const result = await runOsascript(
      `POSIX path of (choose file name with prompt "${safeTitle}" default name "${safeName}")`
    );
    if (result.error) {
      return { cancelled: true, supported: false, error: result.error };
    }
    const chosen = result.stdout.trim();
    if (result.code !== 0 || !chosen) {
      return { cancelled: true, supported: true };
    }
    return { cancelled: false, supported: true, filePath: chosen };
  }

  return {
    cancelled: true,
    supported: false,
    error: "Native save dialog is not available on this OS.",
  };
}

/**
 * Builds the exact verbatim argument for Windows `explorer.exe` so paths with spaces
 * or commas are never broken by Node's default argument quoting (which wraps `/select,`
 * inside the quotes and causes Explorer to fall back to Documents).
 */
export function buildWindowsExplorerRevealArgs(targetPath: string, isDirectory: boolean): string[] {
  const winPath = targetPath.replace(/\//g, "\\").replace(/"/g, "");
  return isDirectory ? [`"${winPath}"`] : [`/select,"${winPath}"`];
}

/**
 * Reveals an exported file in the OS file manager (File Explorer on Windows, Finder on macOS).
 * Falls back to opening the parent directory if the file itself was moved or renamed.
 */
export function revealFileInExplorer(filePath: string): boolean {
  const resolved = path.resolve(filePath);
  const fileExists = existsSync(resolved);
  let targetPath = resolved;
  let isDirectory = false;

  if (fileExists) {
    try {
      isDirectory = statSync(resolved).isDirectory();
    } catch {
      isDirectory = false;
    }
  } else {
    const parentDir = path.dirname(resolved);
    if (!existsSync(parentDir)) return false;
    targetPath = parentDir;
    isDirectory = true;
  }

  try {
    if (process.platform === "win32") {
      const args = buildWindowsExplorerRevealArgs(targetPath, isDirectory);
      const proc = spawn("explorer.exe", args, {
        detached: true,
        stdio: "ignore",
        windowsVerbatimArguments: true,
      });
      proc.unref();
      return true;
    }
    if (process.platform === "darwin") {
      const args = isDirectory ? [targetPath] : ["-R", targetPath];
      const proc = spawn("open", args, {
        detached: true,
        stdio: "ignore",
      });
      proc.unref();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
