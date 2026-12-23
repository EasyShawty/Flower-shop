/** Edits to a bouquet of several flower types. Pure. */
import type { BouquetParams, FlowerKind, FlowerLook, FlowerParams } from '../contracts/types';
import { FLOWER_KINDS, bouquetKinds } from '../geometry/bouquet';

export function mixCounts(b: BouquetParams, count = b.count): Record<FlowerKind, number> {
  const out = { rose: 0, lily: 0, tulip: 0 };
  for (const k of bouquetKinds({ ...b, count })) out[k]++;
  return out;
}

/** Stores the counts; a bouquet that is all the current type again drops the mix. */
function withMix(b: BouquetParams, mix: Record<FlowerKind, number>): BouquetParams {
  const count = mix.rose + mix.lily + mix.tulip;
  if (mix[b.template.kind] !== count) return { ...b, count, mix };
  const { mix: _mix, looks: _looks, ...rest } = b;
  return { ...rest, count };
}

/** A new total. Extra flowers are the current type; removals take the current type first. */
export function withCount(b: BouquetParams, count: number): BouquetParams {
  if (!b.mix) return { ...b, count };
  const mix = mixCounts(b);
  let diff = count - b.count;
  if (diff > 0) mix[b.template.kind] += diff;
  for (const k of [b.template.kind, ...FLOWER_KINDS]) {
    const take = Math.min(mix[k], Math.max(0, -diff));
    mix[k] -= take;
    diff += take;
  }
  return withMix(b, mix);
}

/** One more or one fewer of `kind`, keeping the total within 1..max. */
export function stepKind(b: BouquetParams, kind: FlowerKind, delta: 1 | -1, max: number): BouquetParams {
  const total = Math.min(b.count, max);
  const mix = mixCounts(b, total);
  if (mix[kind] + delta < 0 || total + delta < 1 || total + delta > max) return b;
  mix[kind] += delta;
  return withMix(b, mix);
}

const lookOf = ({ colorPrimary, colorSecondary, colorCentre }: FlowerParams): FlowerLook => ({
  colorPrimary,
  colorCentre,
  ...(colorSecondary ? { colorSecondary } : {}),
});

/** Edits the current flower. In a mix, changing its type leaves the flowers and their colours as they are. */
export function editTemplate(b: BouquetParams, next: FlowerParams): BouquetParams {
  if (!b.mix || next.kind === b.template.kind) return { ...b, template: next };
  const saved = b.looks?.[next.kind];
  const template = saved ? { ...next, colorSecondary: undefined, ...saved } : next;
  if (!template.colorSecondary) delete template.colorSecondary;
  return { ...b, mix: mixCounts(b), looks: { ...b.looks, [b.template.kind]: lookOf(b.template) }, template };
}
