import { containsEmoji, splitEmojiRuns } from "./emoji.js";

const VOWEL_RE = /^[aeiouáéíóúàèìòùâêîôûäëïöü]$/i;
const LETTER_RE = /^[a-zñáéíóúàèìòùâêîôûäëïöü]$/i;

/**
 * Digraphs & consonant onset clusters that stay together at the start of a syllable
 * across Philippine languages (Cebuano/Tagalog `ng`) and English.
 */
const ONSET_CLUSTERS_3 = new Set(["str", "spr", "scr", "spl", "shr", "thr", "squ"]);
const ONSET_CLUSTERS_2 = new Set([
  "ng",
  "bl",
  "br",
  "ch",
  "cl",
  "cr",
  "dr",
  "fl",
  "fr",
  "gl",
  "gr",
  "kl",
  "kr",
  "ph",
  "pl",
  "pr",
  "sc",
  "sh",
  "sk",
  "sl",
  "sm",
  "sn",
  "sp",
  "st",
  "sw",
  "th",
  "tl",
  "tr",
  "ts",
  "tw",
  "wh",
  "wr",
]);

/**
 * Diphthongs / vowel digraphs commonly sung as a single beat in Filipino and English.
 * Distinct vowel hiatus pairs common in Cebuano/Tagalog (e.g. `aa` in pa-a-lam, `ai` in ka-i-bi-gan,
 * `uo` in tu-o, `ia` in bi-ya, `eo`, `io`, `ua`, `ue`, `ui`) split cleanly across syllables.
 */
const SINGLE_SYLLABLE_VOWEL_PAIRS = new Set([
  "ay",
  "aw",
  "ey",
  "ew",
  "iw",
  "oy",
  "uy",
  "ou",
  "oo",
  "ee",
  "ea",
  "ie",
  "ei",
  "au",
]);

function isVowel(ch: string): boolean {
  return VOWEL_RE.test(ch);
}

function isLetter(ch: string): boolean {
  return LETTER_RE.test(ch);
}

function isSilentTrailingE(coreLower: string): boolean {
  if (coreLower.length < 4 || !coreLower.endsWith("e")) return false;
  // Keep `-le` syllables (e.g. lit-tle, peo-ple) intact as their own syllable
  if (coreLower.endsWith("le") && !isVowel(coreLower[coreLower.length - 3] ?? "")) {
    return false;
  }
  const prev = coreLower[coreLower.length - 2] ?? "";
  if (isVowel(prev)) return false;
  // Must contain an earlier vowel nucleus so words like "be"/"me" stay intact
  for (let i = 0; i < coreLower.length - 2; i++) {
    if (isVowel(coreLower[i])) return true;
  }
  return false;
}

/**
 * Splits a pure alphabetic word (no leading/trailing punctuation or hyphens) into
 * phonetic syllables suited for Cebuano, Tagalog/Filipino, Hiligaynon, Ilokano, and English.
 * Strict invariant: returned parts always concatenate back to `core` verbatim.
 */
function syllabifyAlphaCore(core: string): string[] {
  if (core.length <= 2) return [core];

  const lower = core.toLowerCase();
  const silentEndE = isSilentTrailingE(lower);
  const scanLen = silentEndE ? core.length - 1 : core.length;

  // Identify vowel nuclei ranges [start, end)
  const nuclei: Array<{ start: number; end: number }> = [];
  let i = 0;
  while (i < scanLen) {
    const ch = lower[i];
    const treatYAsVowel =
      ch === "y" &&
      i > 0 &&
      !isVowel(lower[i - 1]) &&
      (i + 1 >= scanLen || !isVowel(lower[i + 1]));

    if (isVowel(ch) || treatYAsVowel) {
      const start = i;
      if (i + 1 < scanLen) {
        const pair = lower.slice(i, i + 2);
        if (SINGLE_SYLLABLE_VOWEL_PAIRS.has(pair)) {
          i += 2;
          nuclei.push({ start, end: i });
          continue;
        }
      }
      i += 1;
      nuclei.push({ start, end: i });
    } else {
      i += 1;
    }
  }

  if (nuclei.length <= 1) return [core];

  // Choose split indices between consecutive vowel nuclei
  const splits: number[] = [];
  for (let n = 0; n < nuclei.length - 1; n++) {
    const curr = nuclei[n];
    const next = nuclei[n + 1];
    const clusterStart = curr.end;
    const clusterEnd = next.start;
    const clusterLen = clusterEnd - clusterStart;

    if (clusterLen <= 0) {
      // Vowel hiatus (e.g. pa-a-lam, ka-i-bi-gan, tu-o)
      splits.push(clusterEnd);
    } else if (clusterLen === 1) {
      // V-CV (e.g. sa-la-mat, hi-gug-ma)
      splits.push(clusterStart);
    } else if (clusterLen === 2) {
      const pair = lower.slice(clusterStart, clusterEnd);
      if (ONSET_CLUSTERS_2.has(pair)) {
        // Keep onset cluster together: ba-ngon, ma-ngi-ta, a-pril
        splits.push(clusterStart);
      } else {
        // VC-CV: gug-ma, min-san, ban-tay
        splits.push(clusterStart + 1);
      }
    } else {
      // 3+ consonants between vowels: keep longest valid onset cluster on the right
      const last3 = lower.slice(clusterEnd - 3, clusterEnd);
      const last2 = lower.slice(clusterEnd - 2, clusterEnd);
      if (ONSET_CLUSTERS_3.has(last3)) {
        splits.push(clusterEnd - 3);
      } else if (ONSET_CLUSTERS_2.has(last2)) {
        splits.push(clusterEnd - 2);
      } else {
        splits.push(clusterEnd - 1);
      }
    }
  }

  const parts: string[] = [];
  let cursor = 0;
  for (const cut of splits) {
    if (cut > cursor && cut < core.length) {
      parts.push(core.slice(cursor, cut));
      cursor = cut;
    }
  }
  if (cursor < core.length) {
    parts.push(core.slice(cursor));
  }

  return parts.length > 0 ? parts : [core];
}

/**
 * Splits a single word token (which may include punctuation, apostrophes, hyphens, or emojis)
 * into karaoke syllables. Strictly preserves every character: `syllabifyWord(w).join("") === w`.
 */
export function syllabifyWord(word: string): string[] {
  if (!word) return [];
  if (word.trim().length === 0) return [word];

  // Keep emoji runs atomic so surrogate pairs / ZWJ sequences are never split
  if (containsEmoji(word)) {
    const runs = splitEmojiRuns(word);
    const out: string[] = [];
    for (const run of runs) {
      if (run.isEmoji) {
        out.push(run.text);
      } else {
        out.push(...syllabifyWord(run.text));
      }
    }
    return out.length > 0 ? out : [word];
  }

  // Honor explicit hyphenated boundaries (e.g. "pag-ibig" -> "pag-", "i", "big")
  const hyphenIdx = word.indexOf("-");
  if (hyphenIdx > 0 && hyphenIdx < word.length - 1) {
    const left = word.slice(0, hyphenIdx + 1);
    const right = word.slice(hyphenIdx + 1);
    return [...syllabifyWord(left), ...syllabifyWord(right)];
  }

  // Separate leading and trailing non-letter punctuation while preserving exact characters
  let start = 0;
  while (start < word.length && !isLetter(word[start])) {
    start++;
  }
  let end = word.length;
  while (end > start && !isLetter(word[end - 1])) {
    end--;
  }

  if (start >= end) {
    return [word];
  }

  const leading = word.slice(0, start);
  const core = word.slice(start, end);
  const trailing = word.slice(end);

  // Contractions with apostrophes (e.g. "don't", "wa'y", "ko'g"): syllabify whole alpha runs
  if (core.includes("'")) {
    const apostropheParts = core.split("'");
    const combined: string[] = [];
    for (let i = 0; i < apostropheParts.length; i++) {
      const piece = apostropheParts[i];
      const suffix = i < apostropheParts.length - 1 ? "'" : "";
      if (!piece) {
        if (combined.length > 0) combined[combined.length - 1] += suffix;
        else combined.push(suffix);
        continue;
      }
      const syls = syllabifyAlphaCore(piece);
      if (suffix) {
        syls[syls.length - 1] += suffix;
      }
      combined.push(...syls);
    }
    if (leading) combined[0] = leading + combined[0];
    if (trailing) combined[combined.length - 1] += trailing;
    return combined;
  }

  const syllables = syllabifyAlphaCore(core);
  if (leading) syllables[0] = leading + syllables[0];
  if (trailing) syllables[syllables.length - 1] += trailing;
  return syllables;
}

/**
 * Estimates relative singing-duration weight for a syllable or word token.
 * Longer vowel-heavy syllables and punctuation pauses naturally receive slightly more beat time.
 */
export function estimateTokenWeight(tokenText: string): number {
  const trimmed = tokenText.trim();
  if (!trimmed) return 0.1;

  let weight = 0;
  let vowelCount = 0;
  for (const ch of trimmed) {
    if (isVowel(ch)) {
      vowelCount++;
      weight += 1.0;
    } else if (isLetter(ch)) {
      weight += 0.35;
    } else if (ch === "," || ch === ";" || ch === ":") {
      weight += 0.85;
    } else if (ch === "." || ch === "!" || ch === "?") {
      weight += 1.25;
    } else {
      weight += 0.25;
    }
  }

  // Ensure every non-empty syllable gets a healthy baseline weight
  return Math.max(0.75, weight + (vowelCount > 0 ? 0.3 : 0));
}
