/** Feature detection: does the engine support lilies? Never assumes. */
import type { GeometryEngine } from '../contracts/types';

export function lilySupported(g: Pick<GeometryEngine, 'validate' | 'defaultFlowerParams'>): boolean {
  try {
    const issues = g.validate({ type: 'flower', flower: g.defaultFlowerParams('lily') });
    return !issues.some((i) => /not[\s_-]*implemented/i.test(`${i.message} ${i.path}`));
  } catch {
    return false;
  }
}
