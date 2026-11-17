/**
 * Server-side check on anything a language model wrote before it reaches the screen.
 * A note that fails goes to the code-built fallback; it is never shown.
 */
const MAX_NOTE_WORDS = 40;
const MAX_NOTE_CHARS = 320;
const MAX_TITLE_CHARS = 90;

const BANNED_PATTERNS: RegExp[] = [
  /\d/,
  /\b(kcal|calorie|calories|macro|macros|gram|grams)\b/i,
  /\b(weight|weigh|diet|diets|dieting|slim|slimming|skinny|lean out|bulk|bulking)\b/i,
  /\b(guilt|guilty|guilt-free|cheat|cheating|sinful|indulgent|naughty|clean|bad|junk|superfood|detox)\b/i,
  /\b(burn|burns|burning|fat-burning|metabolism|blood sugar|blood pressure|cholesterol|immune|immunity|disease|cure|cures|heal|heals|prevent|prevents|medical|doctor)\b/i,
  /https?:|www\./i,
  /[<>{}[\]`]/,
];

function hasBannedContent(text: string): boolean {
  return BANNED_PATTERNS.some((pattern) => pattern.test(text));
}

function tidy(raw: string): string {
  return raw
    .replace(/\*\*/g, "")
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Returns the cleaned note, or null when it must not be shown. */
export function checkAiNote(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const note = tidy(raw);
  if (!note || note.length > MAX_NOTE_CHARS) return null;
  if (note.split(" ").length > MAX_NOTE_WORDS) return null;
  if (hasBannedContent(note)) return null;
  return note;
}

/** Returns the cleaned dish title, or null when it must not be shown. */
export function checkAiDishTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = tidy(raw);
  if (!title || title.length > MAX_TITLE_CHARS) return null;
  if (hasBannedContent(title)) return null;
  return title;
}

/** Makes user-typed text safe to place inside a prompt as quoted data. */
export function quoteForPrompt(value: string, maxLength = 120): string {
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/["`\\]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
  return JSON.stringify(cleaned);
}
