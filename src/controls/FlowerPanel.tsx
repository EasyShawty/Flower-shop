/** Flower settings: type, seed, shape sliders and colours. All ranges come from PARAM_RANGES. */
import { PARAM_RANGES, type FlowerKind, type FlowerParams } from '../contracts/types';
import { FLOWER_KIND_OPTIONS } from './constants';
import { PresetSwatches } from './PresetSwatches';
import type { ColourPreset } from './presets';
import { CheckField, ColorField, RadioGroup, Section, SeedField, SliderField } from './fields';

export function FlowerPanel(props: {
  flower: FlowerParams;
  /** Seed shown in the seed field (the bouquet seed in bouquet mode). */
  seed: number;
  edit: (fn: (f: FlowerParams) => FlowerParams) => void;
  onSeed: (seed: number) => void;
  onRandomiseSeed: () => void;
  onPreset: (preset: ColourPreset) => void;
  /** Switching the flower type loads that type's own defaults (colours, proportions) but keeps seed and density. */
  onKind: (kind: FlowerKind) => void;
  /** False when the engine does not support lilies yet: the Lily option is disabled. */
  lilyEnabled?: boolean;
  /** Only passed in bouquet mode. */
  mixed?: { pressed: boolean; onToggle: () => void };
}) {
  const { flower: f, edit } = props;
  const set = (patch: Partial<FlowerParams>) => edit((prev) => ({ ...prev, ...patch }));
  const hasSecondary = f.colorSecondary !== undefined;

  return (
    <Section title="Flower">
      <RadioGroup<FlowerKind>
        legend="Flower type"
        value={f.kind}
        options={FLOWER_KIND_OPTIONS.map((o) =>
          o.value === 'lily' && props.lilyEnabled === false && f.kind !== 'lily'
            ? { ...o, disabled: true, title: 'Lily is not available in this engine yet.' }
            : o,
        )}
        onChange={(kind) => props.onKind(kind)}
      />
      <SeedField value={props.seed} onChange={props.onSeed} onRandomise={props.onRandomiseSeed} />

      <SliderField
        label="Petal count"
        value={f.petalCount}
        range={PARAM_RANGES.petalCount}
        disabled={f.kind === 'lily'}
        hint={f.kind === 'lily' ? 'Lilies always have 6 tepals.' : undefined}
        onChange={(petalCount) => set({ petalCount })}
      />
      <SliderField
        label="Petal curl"
        value={f.petalCurl}
        range={PARAM_RANGES.petalCurl}
        onChange={(petalCurl) => set({ petalCurl })}
      />
      <SliderField
        label="Openness"
        value={f.openness}
        range={PARAM_RANGES.openness}
        onChange={(openness) => set({ openness })}
      />
      <SliderField
        label="Size"
        value={f.size}
        range={PARAM_RANGES.size}
        onChange={(size) => set({ size })}
      />
      <SliderField
        label="Stem height"
        value={f.stemHeight}
        range={PARAM_RANGES.stemHeight}
        onChange={(stemHeight) => set({ stemHeight })}
      />
      <SliderField
        label="Stem bend"
        value={f.stemBend}
        range={PARAM_RANGES.stemBend}
        onChange={(stemBend) => set({ stemBend })}
      />
      <SliderField
        label="Leaf count"
        value={f.leafCount}
        range={PARAM_RANGES.leafCount}
        onChange={(leafCount) => set({ leafCount })}
      />
      <SliderField
        label="Point density"
        value={f.pointDensity}
        range={PARAM_RANGES.pointDensity}
        onChange={(pointDensity) => set({ pointDensity })}
      />

      <PresetSwatches flower={f} onPick={props.onPreset} mixed={props.mixed} />
      <ColorField label="Petal colour" value={f.colorPrimary} onChange={(colorPrimary) => set({ colorPrimary })} />
      <CheckField
        label="Use secondary colour"
        checked={hasSecondary}
        onChange={(on) =>
          edit((prev) => {
            if (on) return { ...prev, colorSecondary: prev.colorSecondary ?? prev.colorPrimary };
            const { colorSecondary: _removed, ...rest } = prev;
            return rest;
          })
        }
      />
      {hasSecondary && (
        <ColorField
          label="Secondary colour"
          value={f.colorSecondary ?? f.colorPrimary}
          onChange={(colorSecondary) => set({ colorSecondary })}
        />
      )}
      <ColorField label="Leaf colour" value={f.colorLeaf} onChange={(colorLeaf) => set({ colorLeaf })} />
      <ColorField label="Centre colour" value={f.colorCentre} onChange={(colorCentre) => set({ colorCentre })} />
    </Section>
  );
}
