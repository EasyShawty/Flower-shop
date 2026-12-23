/** Vocabulary for the rule-based interpreter. Plain data, no logic. */

const set = (s: string): ReadonlySet<string> => new Set(s.split(/\s+/).filter(Boolean));

export const UNITS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};
export const NUMBER_WORDS: Readonly<Record<string, number>> = {
  zero: 0, ...UNITS, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
export const TENS: Readonly<Record<string, number>> = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };
export const PAIR_WORDS: Readonly<Record<string, number>> = { couple: 2, pair: 2, duo: 2, trio: 3 };
export const VAGUE_WORDS = set('few several many lots lot plenty');

export const ROSE_WORDS = set('rose roses');
export const LILY_WORDS = set('lily lilies lilly lillies');
export const TULIP_WORDS = set('tulip tulips');
export const GENERIC_FLOWER_WORDS = set('flower flowers blooms blossoms');
export const PLURAL_FLOWER_WORDS = set('roses lilies lillies tulips flowers blooms blossoms');
export const BOUQUET_WORDS = set('bouquet bunch bundle arrangement posy nosegay cluster');
export const SINGLE_WORDS = set('single lone solo');
export const PETAL_WORDS = set('petal petals tepal tepals');
export const LEAF_WORDS = set('leaf leaves leafs foliage');
export const STEM_WORDS = set('stem stems');
export const CENTRE_WORDS = set('centre centres center centers heart hearts middle');
export const EDGE_WORDS = set('tip tips edge edges');

export const INTENSIFIERS = set('very extremely super ultra really extra highly');
export const WEAKENERS = set('slightly somewhat partly partially lightly');
export const FULLERS = set('fully completely full totally');

export const TIGHT_WORDS = set('tight tightly');
export const CLOSED_WORDS = set('closed bud buds budding unopened');
export const OPEN_WORDS = set('open opened blooming bloom blossom blossoming');
export const TALL_WORDS = set('tall long lanky towering');
export const SHORT_WORDS = set('short stubby stumpy');
export const CURVED_WORDS = set('curved curvy bent bending curving arched arching wavy twisted');
export const STRAIGHT_WORDS = set('straight upright stiff rigid');
export const CURLY_WORDS = set('curled curly ruffled frilly curling');
export const FLAT_WORDS = set('flat smooth');
export const DENSE_WORDS = set('dense densely detailed intricate thick');
export const SPARSE_WORDS = set('sparse minimal simple airy');
export const BIG_WORDS = set('big large huge giant');
export const SMALL_WORDS = set('small tiny little mini miniature');
export const LUSH_WORDS = set('leafy lush');
export const LEAFLESS_WORDS = set('leafless bare');
export const PACKED_WORDS = set('packed crowded layered');
export const WIDE_SPREAD_WORDS = set('fan fanned loose spread spreading scattered');
export const COMPACT_WORDS = set('compact clustered together');
export const STAGGER_WORDS = set('staggered uneven');
export const MIXED_WORDS = set('mixed multicolor multicolour multicolored multicoloured colorful colourful assorted rainbow');
export const UNIFORM_WORDS = set('uniform matching identical');
export const COLOUR_NOUNS = set('colour colours color colors');

export const RENDER_WORDS: Readonly<Record<string, 'points' | 'ascii' | 'words'>> = {
  ascii: 'ascii',
  words: 'words', typography: 'words', typographic: 'words',
  particles: 'points', particle: 'points', points: 'points', dots: 'points', dotted: 'points',
};

/** Words that carry no setting and are never reported as unknown. */
export const STOPWORDS = set(
  `a an the of with and or in on at to for from by as is are be it its this that these those some any
   me my i we you your please create make build generate draw show give want would like need render
   design paint grow produce beautiful pretty nice lovely gorgeous fresh has have having got plus also
   about around into up out kind sort type looking look looks but then them there their`,
);

export const COLOR_MODIFIERS = set('light pale dark deep bright hot baby');

export const COLORS: Readonly<Record<string, string>> = {
  red: '#d62839', crimson: '#b5122e', scarlet: '#e63322', burgundy: '#7a1230', maroon: '#6d1a2b',
  pink: '#ff7eb6', blush: '#f6c1c9', magenta: '#d4219a', fuchsia: '#d4219a',
  white: '#f6f4ef', ivory: '#f4ecd0', cream: '#f4ecd0',
  yellow: '#f5d130', gold: '#e6b422', golden: '#e6b422',
  orange: '#f28c28', peach: '#ffbf9e', coral: '#ff7f6e', salmon: '#fa8c7e',
  purple: '#8e44ad', violet: '#8f5fe8', lavender: '#b79ce0', lilac: '#c8a2c8',
  blue: '#3b6fd8', navy: '#1f2f6b', turquoise: '#2bc4c0',
  black: '#1a1a22', green: '#2f8f3a',
};
export const HOT_PINK = '#ff3d8f';

function parse(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function mixHex(hex: string, target: string, t: number): string {
  const a = parse(hex);
  const b = parse(target);
  const ch = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * t).toString(16).padStart(2, '0');
  return `#${ch(0)}${ch(1)}${ch(2)}`;
}

/** Apply a shade word ("light", "dark", ...) to a base colour. */
export function shade(base: string, modifier: string | undefined, word: string): string {
  switch (modifier) {
    case 'light': return mixHex(base, '#ffffff', 0.4);
    case 'pale':
    case 'baby': return mixHex(base, '#ffffff', 0.6);
    case 'dark':
    case 'deep': return mixHex(base, '#000000', 0.35);
    case 'hot': return word === 'pink' ? HOT_PINK : base;
    default: return base;
  }
}
