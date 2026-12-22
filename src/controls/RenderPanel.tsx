/** Render settings. Changes go straight to the renderer through updateStyle. */
import { useState } from 'react';
import type { RenderMode, RenderQuality, RenderStats, RenderStyle, StudioRenderer } from '../contracts/types';
import { QUALITY_OPTIONS, RENDER_MODE_OPTIONS, RENDER_RANGES, LOAD_STYLE_OPTIONS } from './constants';
import { ButtonField, CheckField, ColorField, RadioGroup, Section, SelectField, SliderField } from './fields';
import { autoQualityLabel } from './quality';
import { WordsPanel } from './WordsPanel';
import { runRendererAction } from './quiet';

/** Render mode, with the word controls directly under it in Words mode. */
export function RenderModeControl(props: {
  style: RenderStyle;
  updateStyle: (patch: Partial<RenderStyle>) => void;
}) {
  return (
    <>
      <RadioGroup<RenderMode>
        legend="Render mode"
        value={props.style.mode}
        options={RENDER_MODE_OPTIONS}
        onChange={(mode) => props.updateStyle({ mode })}
      />
      {props.style.mode === 'words' && <WordsPanel style={props.style} updateStyle={props.updateStyle} />}
    </>
  );
}

export function RenderPanel(props: {
  style: RenderStyle;
  updateStyle: (patch: Partial<RenderStyle>) => void;
  resetCamera: () => void;
  stats: RenderStats | null;
  renderer: Pick<StudioRenderer, 'playAssembly'> | null;
  reportError: (e: unknown) => void;
}) {
  const { style: s, updateStyle, renderer } = props;
  const [note, setNote] = useState<string | null>(null);

  const replay = () => {
    if (!renderer) return;
    const out = runRendererAction(
      () => renderer.playAssembly(),
      'Assembly replay is not available in this renderer yet.',
    );
    if (out.ok) setNote(null);
    else if (out.quiet) setNote(out.message);
    else props.reportError(out.error);
  };

  const qualityOptions = QUALITY_OPTIONS.map((o) => ({
    value: o.value as RenderQuality,
    label: o.value === 'auto' ? autoQualityLabel(s.quality, props.stats) : o.label,
  }));

  return (
    <Section title="Render">
      <RadioGroup<NonNullable<RenderStyle['loadStyle']>>
        legend="Loading style"
        value={props.style.loadStyle ?? 'parts'}
        options={LOAD_STYLE_OPTIONS}
        onChange={(loadStyle) => {
          props.updateStyle({ loadStyle });
          props.renderer?.playAssembly();
        }}
      />
      <SelectField<RenderQuality>
        label="Quality"
        value={s.quality}
        options={qualityOptions}
        onChange={(quality) => updateStyle({ quality })}
      />
      <CheckField label="Physics (sway on sweep)" checked={s.physics} onChange={(physics) => updateStyle({ physics })} />
      <CheckField
        label="Assembly animation"
        checked={s.assembly}
        onChange={(assembly) => updateStyle({ assembly })}
      />
      <ButtonField label="Replay assembly" onClick={replay} />
      <div aria-live="polite" className="ctl-hint">
        {note ?? ''}
      </div>
      <SliderField
        label="Point size"
        value={s.pointSize}
        range={RENDER_RANGES.pointSize}
        onChange={(pointSize) => updateStyle({ pointSize })}
      />
      <SliderField
        label="Lighting"
        value={s.lighting}
        range={RENDER_RANGES.lighting}
        onChange={(lighting) => updateStyle({ lighting })}
      />
      <SliderField
        label="Depth fade"
        value={s.depthFade}
        range={RENDER_RANGES.depthFade}
        onChange={(depthFade) => updateStyle({ depthFade })}
      />
      <ColorField
        label="Background colour"
        value={s.background}
        onChange={(background) => updateStyle({ background })}
      />
      <CheckField
        label="Auto-rotate"
        checked={s.autoRotate}
        onChange={(autoRotate) => updateStyle({ autoRotate })}
      />
      <SliderField
        label="Rotation speed"
        value={s.autoRotateSpeed}
        range={RENDER_RANGES.autoRotateSpeed}
        disabled={!s.autoRotate}
        onChange={(autoRotateSpeed) => updateStyle({ autoRotateSpeed })}
      />
      <ButtonField label="Reset camera" onClick={props.resetCamera} />
    </Section>
  );
}
