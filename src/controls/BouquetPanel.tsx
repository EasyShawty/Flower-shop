/** Bouquet settings (the template is edited in FlowerPanel). Ranges come from PARAM_RANGES. */
import { PARAM_RANGES, type BouquetParams } from '../contracts/types';
import { Section, SliderField } from './fields';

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
