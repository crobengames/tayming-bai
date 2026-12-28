import { readFileSync } from "node:fs";

/**
 * PreToolUse safety guard for Tayming Bai.
 * Hard-denies remote git mutations, repository/.git deletion, and destructive git rewrites
 * while allowing safe local git operations (status, add, commit, diff, log, branch, checkout).
 */

const BLOCKED_PATTERNS = [
  {
    regex: /\bgit\s+(?:-[^\s]+\s+)*push\b/i,
    reason: "Blocked: git push is forbidden by repository agent guard. Commit locally on main only.",
  },
  {
    regex: /\bgit\s+(?:-[^\s]+\s+)*remote\s+(?:remove|rm|set-url|rename)\b/i,
    reason: "Blocked: mutating git remotes is forbidden by repository agent guard.",
  },
  {
    regex: /\bgh\s+(?:repo\s+(?:delete|create|archive|rename|edit)|pr\s+(?:create|merge|close|edit)|release\s+(?:create|delete|upload))\b/i,
    reason: "Blocked: remote GitHub repository mutations via gh CLI are forbidden by repository agent guard.",
  },
  {
    regex: /\bgit\s+(?:-[^\s]+\s+)*reset\s+--hard\b/i,
    reason: "Blocked: git reset --hard is forbidden by repository agent guard.",
  },
  {
    regex: /\bgit\s+(?:-[^\s]+\s+)*clean\b[^;&|\n]*\s-[a-zA-Z]*f/i,
    reason: "Blocked: forced git clean (-f/-fd/-fx) is forbidden by repository agent guard.",
  },
  {
    regex: /\bgit\s+(?:-[^\s]+\s+)*branch\b[^;&|\n]*\s-D\b/,
    reason: "Blocked: forced branch deletion (git branch -D) is forbidden by repository agent guard.",
  },
  {
    regex: /\bgit\s+(?:-[^\s]+\s+)*(?:filter-branch|filter-repo)\b/i,
    reason: "Blocked: destructive git history rewrites are forbidden by repository agent guard.",
  },
  {
    regex: /\b(?:rm|Remove-Item|del|erase|rd|rmdir)\b[^;&|\n]*(?:[\\/]|^|\s|"|')\.git(?:[\\/\s"']|$)/i,
    reason: "Blocked: deleting the .git directory is forbidden by repository agent guard.",
  },
  {
    regex: /\b(?:rm|Remove-Item|rd|rmdir)\b[^;&|\n]*Tayming\s*Bai(?:[\\/\s"']|$)/i,
    reason: "Blocked: deleting the repository directory is forbidden by repository agent guard.",
  },
];

function respond(decision, reason) {
  const payload = reason ? { decision, reason } : { decision };
  process.stdout.write(JSON.stringify(payload));
}

try {
  const raw = readFileSync(0, "utf8").trim();
  if (!raw) {
    respond("allow");
    process.exit(0);
  }

  const input = JSON.parse(raw);
  const commandLine = String(input?.toolCall?.args?.CommandLine ?? "");

  for (const rule of BLOCKED_PATTERNS) {
    if (rule.regex.test(commandLine)) {
      respond("deny", rule.reason);
      process.exit(0);
    }
  }

  respond("allow");
} catch {
  // Never crash the hook on unexpected input format; fail safely
  respond("allow");
}
