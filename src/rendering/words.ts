/** Words mode helpers (pure). Word SELECTION lives in utils/wordLayout (Art 2); this is only atlas and instance maths. */

export const WORDS = { max: 8000, cellW: 256, cellH: 64, maxTexture: 2048 } as const;

export interface AtlasLayout { cols: number; rows: number; width: number; height: number; cellW: number; cellH: number }

/** One cell (4:1) per vocabulary entry in a power-of-two-free but <= 2048 px texture (256 words = 8 x 32). */
export function atlasLayout(vocabulary: number): AtlasLayout {
  const n = Math.max(1, Math.min(256, Math.floor(vocabulary) || 1));
  const maxCols = Math.floor(WORDS.maxTexture / WORDS.cellW);
  const cols = Math.max(1, Math.min(maxCols, Math.ceil(Math.sqrt(n / 4))));
  const rows = Math.ceil(n / cols);
  const needCols = rows * WORDS.cellH > WORDS.maxTexture ? maxCols : cols;
  const r = Math.ceil(n / needCols);
  return { cols: needCols, rows: r, width: needCols * WORDS.cellW, height: r * WORDS.cellH, cellW: WORDS.cellW, cellH: WORDS.cellH };
}

/** Top-left pixel of the cell for vocabulary entry `i`. */
export function atlasCell(layout: AtlasLayout, i: number): { x: number; y: number } {
  return { x: (i % layout.cols) * layout.cellW, y: Math.floor(i / layout.cols) * layout.cellH };
}

/** Instance indices per source groupId, so a plucked petal can carry its words. */
export function instancesByGroup(source: ArrayLike<number>, groupIds: ArrayLike<number>, count: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (let k = 0; k < count; k++) {
    const g = groupIds[source[k]];
    let list = out.get(g);
    if (!list) out.set(g, (list = []));
    list.push(k);
  }
  return out;
}
