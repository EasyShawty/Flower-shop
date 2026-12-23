/**
 * Built-in fallback defaults for the rule-based interpreter (ART 4).
 * Only used when no geometry defaults are supplied to createRuleBasedInterpreter().
 */
import type { BouquetParams, FlowerKind, FlowerParams } from '../contracts/types';

export interface InterpreterDefaults {
  flower: (kind: FlowerKind) => FlowerParams;
  bouquet: () => BouquetParams;
}

function flower(kind: FlowerKind): FlowerParams {
  if (kind === 'tulip') {
    return {
      ...flower('lily'), kind, openness: 0.35, leafCount: 2,
      colorPrimary: '#e8344e', colorSecondary: '#ffb03a', colorCentre: '#3b2a20',
    };
  }
  return kind === 'rose'
    ? {
        kind: 'rose', seed: 1, petalCount: 24, petalCurl: 1, openness: 0.6, size: 1,
        stemHeight: 2, stemBend: 0.1, leafCount: 3,
        colorPrimary: '#d6336c', colorSecondary: '#f8a5c2', colorLeaf: '#2f7d32', colorCentre: '#f5c542',
        pointDensity: 7,
      }
    : {
        kind: 'lily', seed: 1, petalCount: 6, petalCurl: 1, openness: 0.9, size: 1,
        stemHeight: 2.5, stemBend: 0.15, leafCount: 4,
        colorPrimary: '#f4f1ea', colorSecondary: '#e07a5f', colorLeaf: '#3b7a3f', colorCentre: '#e9b44c',
        pointDensity: 7,
      };
}

export const BUILT_IN_DEFAULTS: InterpreterDefaults = {
  flower,
  bouquet: () => ({
    seed: 1, count: 7, template: flower('rose'), spread: 0.5, heightVariation: 0.3, colorVariation: 0.3,
  }),
};
