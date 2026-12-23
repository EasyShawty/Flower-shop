/** Flower settings, split so the panel can show type and colour first and fold the rest away. */
import { PARAM_RANGES, type FlowerKind, type FlowerParams } from '../contracts/types';
import { FLOWER_KIND_OPTIONS } from './constants';
import { CheckField, ColorField, RadioGroup, SeedField, SliderField } from './fields';

type Edit = (fn: (f: FlowerParams) => FlowerParams) => void;
const patcher = (edit: Edit) => (patch: Partial<FlowerParams>) => edit((prev) => ({ ...prev, ...patch }));

export function FlowerTypeControl(props: {
  flower: FlowerParams;
  onKind: (kind: FlowerKind) => void;
  /** False when the engine does not support lilies yet: the Lily option is disabled. */
  lilyEnabled?: boolean;
  /** Tulips cannot be put in a bouquet yet. */
  inBouquet?: boolean;
}) {
  return (
    <RadioGroup<FlowerKind>
      legend="Flower type"
      value={props.flower.kind}
      options={FLOWER_KIND_OPTIONS.map((o) =>
        o.value === 'tulip' && props.inBouquet
          ? { ...o, disabled: true, title: 'Tulips come as single flowers for now.' }
          : o.value === 'lily' && props.lilyEnabled === false && props.flower.kind !== 'lily'
          ? { ...o, disabled: true, title: 'Lily is not available in this engine yet.' }
          : o,
      )}
      onChange={props.onKind}
    />
  );
}

export function FlowerShapeControls(props: {
  flower: FlowerParams;
  /** Seed shown in the seed field (the bouquet seed in bouquet mode). */
  seed: number;
  edit: Edit;
  onSeed: (seed: number) => void;
  onRandomiseSeed: () => void;
}) {
  const f = props.flower;
  const set = patcher(props.edit);
  return (
    <>
      <SeedField value={props.seed} onChange={props.onSeed} onRandomise={props.onRandomiseSeed} />
      <SliderField
        label="Petal count"
        value={f.petalCount}
        range={PARAM_RANGES.petalCount}
        disabled={f.kind !== 'rose'}
        hint={f.kind === 'rose' ? undefined : f.kind === 'lily' ? 'Lilies always have 6 tepals.' : 'Tulips always have 6 petals.'}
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

    </>
  );
}

export function FlowerColourControls(props: { flower: FlowerParams; edit: Edit }) {
  const { flower: f, edit } = props;
  const set = patcher(edit);
  const hasSecondary = f.colorSecondary !== undefined;
  return (
    <>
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
    </>
  );
}
