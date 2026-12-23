/** Bouquet settings (the template is edited in FlowerPanel). Ranges come from PARAM_RANGES. */
import { PARAM_RANGES, type BouquetParams } from '../contracts/types';
import { RadioGroup, Section, SliderField } from './fields';

export function BouquetPanel(props: {
  bouquet: BouquetParams;
  onChange: (patch: Partial<BouquetParams>) => void;
}) {
  const { bouquet: b, onChange } = props;
  return (
    <Section title="Bouquet">
      <SliderField
        label="Flower count"
        value={b.count}
        range={PARAM_RANGES.bouquetCount}
        onChange={(count) => onChange({ count })}
      />
      <SliderField
        label="Spread"
        value={b.spread}
        range={PARAM_RANGES.spread}
        onChange={(spread) => onChange({ spread })}
      />
      <SliderField
        label="Height variation"
        value={b.heightVariation}
        range={PARAM_RANGES.heightVariation}
        onChange={(heightVariation) => onChange({ heightVariation })}
      />
      <SliderField
        label="Colour variation"
        value={b.colorVariation}
        range={PARAM_RANGES.colorVariation}
        onChange={(colorVariation) => onChange({ colorVariation })}
      />
    </Section>
  );
}

export const WRAP_STYLES = [
  { label: 'Black & red', wrapColor: '#1c1a1f', ribbonColor: '#c1121f' },
  { label: 'Kraft & pink', wrapColor: '#d8bc94', ribbonColor: '#f08ba6' },
  { label: 'Pink & white', wrapColor: '#f4b6c8', ribbonColor: '#ffffff' },
] as const;

/** Paper wrap and ribbon (simple menu, bouquets over 4 flowers). */
export function WrapPanel(props: {
  bouquet: BouquetParams;
  onChange: (patch: Partial<BouquetParams>) => void;
}) {
  const { bouquet: b, onChange } = props;
  const on = b.wrap !== 'none';
  const colour = (key: 'wrapColor' | 'ribbonColor', label: string, fallback: string) => (
    <label className="ctl-row">
      {label}
      <input type="color" value={b[key] ?? fallback} onChange={(e) => onChange({ [key]: e.currentTarget.value })} />
    </label>
  );
  return (
    <Section title="Wrapping">
      <div role="group" aria-label="Wrap styles" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {WRAP_STYLES.map(({ label, wrapColor, ribbonColor }) => (
          <button
            key={label}
            type="button"
            className="ctl-btn"
            aria-pressed={on && b.wrapColor === wrapColor && b.ribbonColor === ribbonColor}
            onClick={() => onChange({ wrap: 'paper', wrapColor, ribbonColor })}
          >
            {label}
          </button>
        ))}
      </div>
      <RadioGroup<'paper' | 'none'>
        legend="Wrap"
        value={on ? 'paper' : 'none'}
        options={[{ value: 'paper', label: 'Wrap on' }, { value: 'none', label: 'Wrap off' }]}
        onChange={(wrap) => onChange({ wrap })}
      />
      {on && (
        <div className="ctl-field">
          {colour('wrapColor', 'Paper colour', '#d8bc94')}
          {colour('ribbonColor', 'Ribbon colour', '#9b2f4d')}
        </div>
      )}
    </Section>
  );
}
