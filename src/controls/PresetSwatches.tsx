/** Round colour swatches as a radio group (arrow keys move and select) and the bouquet "Mixed" option. */
import { useRef } from 'react';
import type { FlowerParams } from '../contracts/types';
import { radioKeyTarget } from './keys';
import { COLOUR_PRESETS, isPresetSelected, type ColourPreset } from './presets';

export function PresetSwatches(props: {
  flower: FlowerParams;
  onPick: (preset: ColourPreset) => void;
  mixed?: { pressed: boolean; onToggle: () => void };
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = COLOUR_PRESETS.findIndex((p) => isPresetSelected(props.flower, p));
  // Roving tab stop: Tab enters the group on the selected swatch (or the first if none is selected).
  const tabStop = selectedIndex >= 0 ? selectedIndex : 0;

  return (
    <div className="ctl-field">
      <div role="radiogroup" aria-label="Colour presets" className="ctl-swatches">
        {COLOUR_PRESETS.map((p, i) => {
          const selected = i === selectedIndex;
          return (
            <button
              key={p.id}
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={i === tabStop ? 0 : -1}
              className={`ctl-swatch${selected ? ' is-selected' : ''}`}
              title={p.label}
              aria-label={p.label}
              style={{ background: `linear-gradient(135deg, ${p.primary} 55%, ${p.secondary} 55%)` }}
              onClick={() => props.onPick(p)}
              onKeyDown={(e) => {
                const target = radioKeyTarget(e.key, i, COLOUR_PRESETS.length);
                if (target === null) return;
                e.preventDefault();
                const next = COLOUR_PRESETS[target];
                if (next) props.onPick(next);
                refs.current[target]?.focus();
              }}
            >
              {selected && <span aria-hidden="true">✓</span>}
            </button>
          );
        })}
      </div>
      {props.mixed && (
        <button
          type="button"
          className="ctl-btn ctl-mixed"
          aria-pressed={props.mixed.pressed}
          title="Each flower gets its own colour shift"
          onClick={props.mixed.onToggle}
        >
          Mixed colours
        </button>
      )}
    </div>
  );
}
