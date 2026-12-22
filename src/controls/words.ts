/** Word list editor logic for Words mode: comma or line separated, trimmed, limited. */
import { WORD_LIMITS } from './constants';

export interface WordListResult {
  /** The words to send to the renderer (at most WORD_LIMITS.maxWords, each at most maxWordLength characters). */
  words: string[];
  /** Words in the text after trimming and dropping empties (before the 30-word cap). */
  total: number;
  /** True if there were more words than the cap and the extra ones were dropped. */
  capped: boolean;
  /** How many words were cut to the length limit. */
  shortened: number;
}

export function parseWordList(text: string): WordListResult {
  const cleaned = text
    .split(/[,\r\n]+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
  let shortened = 0;
  const limited = cleaned.map((w) => {
    const chars = Array.from(w);
    if (chars.length <= WORD_LIMITS.maxWordLength) return w;
    shortened++;
    return chars.slice(0, WORD_LIMITS.maxWordLength).join('');
  });
  return {
    words: limited.slice(0, WORD_LIMITS.maxWords),
    total: cleaned.length,
    capped: cleaned.length > WORD_LIMITS.maxWords,
    shortened,
  };
}

export const formatWordList = (words: readonly string[]): string => words.join(', ');
