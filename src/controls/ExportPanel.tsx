/** Save PNG: size, transparent background, download as flower-studio.png. Errors go to the message area. */
import { useEffect, useId, useRef, useState } from 'react';
import type { StudioRenderer } from '../contracts/types';
import { EXPORT_FILENAME, EXPORT_SIZES, type ExportSizeId } from './constants';
import { buildExportOptions, downloadBlob } from './exportSettings';
import { ButtonField, CheckField, Section } from './fields';

export function ExportPanel(props: {
  renderer: StudioRenderer | null;
  reportError: (e: unknown) => void;
}) {
  const { renderer, reportError } = props;
  const sizeId = useId();
  const [size, setSize] = useState<ExportSizeId>('current');
  const [transparent, setTransparent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function save() {
    if (!renderer || saving) return;
    setSaving(true);
    setSaved(false);
    try {
      const blob = await renderer.exportImage(buildExportOptions(size, transparent));
      downloadBlob(blob, EXPORT_FILENAME);
      if (alive.current) setSaved(true);
    } catch (e) {
      reportError(e);
    } finally {
      if (alive.current) setSaving(false);
    }
  }

  return (
    <Section title="Export">
      <div className="ctl-field">
        <label htmlFor={sizeId}>Image size</label>
        <select id={sizeId} value={size} onChange={(e) => setSize(e.currentTarget.value as ExportSizeId)}>
          {EXPORT_SIZES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <CheckField label="Transparent background" checked={transparent} onChange={setTransparent} />
      <ButtonField label={saving ? 'Saving…' : 'Save PNG'} onClick={() => void save()} />
      <div aria-live="polite" className="ctl-hint">
        {saved ? `Saved ${EXPORT_FILENAME}.` : ''}
      </div>
    </Section>
  );
}
