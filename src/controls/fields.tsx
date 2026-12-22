/**
 * Small reusable, labelled, keyboard-operable controls (ART 4).
 * Native inputs are used throughout so keyboard and screen-reader behaviour is built in.
 */
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';

export interface RangeSpec {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

function decimals(step: number): number {
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/** How far along its range a value is (for the filled part of the slider track). */
function fillPercent(value: number, range: RangeSpec): number {
  if (!Number.isFinite(value) || range.max <= range.min) return 0;
  return Math.round(Math.min(1, Math.max(0, (value - range.min) / (range.max - range.min))) * 100);
}

/** A collapsed section. Native details/summary, so it is keyboard operable and keeps its state. */
export function Fold(props: { title: string; children: ReactNode }) {
  return (
    <details className="ctl-fold">
      <summary>{props.title}</summary>
      <div className="ctl-fold-body">{props.children}</div>
    </details>
  );
}

export function Section(props: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="ctl-section" aria-labelledby={id}>
      <h3 id={id}>{props.title}</h3>
      {props.children}
    </section>
  );
}

export function SliderField(props: {
  label: string;
  value: number;
  range: RangeSpec;
  onChange: (value: number) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const { label, value, range, onChange, disabled, hint } = props;
  const id = useId();
  const hintId = `${id}-hint`;
  const shown = Number.isFinite(value) ? value.toFixed(decimals(range.step)) : '–';
  return (
    <div className="ctl-field">
      <div className="ctl-row">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{shown}</output>
      </div>
      <input
        id={id}
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={Number.isFinite(value) ? value : range.min}
        disabled={disabled}
        aria-valuetext={shown}
        style={{ '--fill': `${fillPercent(value, range)}%` } as CSSProperties}
        aria-describedby={hint ? hintId : undefined}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
      {hint && (
        <div id={hintId} className="ctl-hint">
          {hint}
        </div>
      )}
    </div>
  );
}

export function RadioGroup<T extends string>(props: {
  legend: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; disabled?: boolean; title?: string }>;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="ctl-group">
      <legend>{props.legend}</legend>
      <div className="ctl-seg">
        {props.options.map((o) => (
          <label key={o.value} title={o.title}>
            <input
              type="radio"
              name={name}
              value={o.value}
              disabled={o.disabled}
              checked={props.value === o.value}
              onChange={() => props.onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;

export function ColorField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="ctl-field ctl-row">
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        type="color"
        value={HEX.test(props.value) ? props.value : '#000000'}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.currentTarget.value)}
      />
    </div>
  );
}

export function CheckField(props: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="ctl-field ctl-check">
      <input
        id={id}
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.currentTarget.checked)}
      />
      <label htmlFor={id}>{props.label}</label>
    </div>
  );
}

export function ButtonField(props: { label: string; onClick: () => void; ariaLabel?: string }) {
  return (
    <button type="button" className="ctl-btn" aria-label={props.ariaLabel} onClick={props.onClick}>
      {props.label}
    </button>
  );
}

/** Integer seed input. Keeps what the person types while it is not yet a valid integer. */
export function SeedField(props: {
  value: number;
  onChange: (value: number) => void;
  onRandomise: () => void;
}) {
  const { value, onChange, onRandomise } = props;
  const id = useId();
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft((d) => (Number(d) === value && d.trim() !== '' ? d : String(value)));
  }, [value]);

  return (
    <div className="ctl-field">
      <label htmlFor={id}>Seed</label>
      <div className="ctl-row ctl-seed">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          value={draft}
          onChange={(e) => {
            const text = e.currentTarget.value;
            setDraft(text);
            const n = Number(text);
            if (text.trim() !== '' && Number.isInteger(n)) onChange(n);
          }}
          onBlur={() => setDraft(String(value))}
        />
        <ButtonField label="New seed" ariaLabel="Randomise seed" onClick={onRandomise} />
      </div>
    </div>
  );
}

export function SelectField<T extends string>(props: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="ctl-field">
      <label htmlFor={id}>{props.label}</label>
      <select id={id} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
