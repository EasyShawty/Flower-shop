/** Label for the Quality "Auto" option: shows the level actually in use when the renderer reports it. */
import type { RenderQuality, RenderStats } from '../contracts/types';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function autoQualityLabel(
  selected: RenderQuality,
  stats: Pick<RenderStats, 'quality'> | null | undefined,
): string {
  return selected === 'auto' && stats?.quality ? `Auto (using ${cap(stats.quality)})` : 'Auto';
}
