/** "Photo to 3D flower (coming soon)": checks type and size, shows a preview. Nothing is sent or processed. */
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { LIMITS } from '../contracts/types';
import { Section } from './fields';
import { formatBytes, validateUpload } from './upload';

interface Chosen {
  name: string;
  size: number;
  url: string;
}

export function UploadCard() {
  const inputId = useId();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [dims, setDims] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const urlRef = useRef<string | null>(null);

  const release = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  };
  useEffect(() => release, []);

  function take(file: File | undefined | null) {
    if (!file) return;
    const check = validateUpload(file);
    release();
    setDims(null);
    if (!check.ok) {
      setChosen(null);
      setMessage(check.message);
      return;
    }
    const url = URL.createObjectURL(file);
    urlRef.current = url;
    setMessage(null);
    setChosen({ name: file.name, size: file.size, url });
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files[0]);
  };

  return (
    <Section title="Photo to 3D flower (coming soon)">
      <div
        className={`ctl-drop${over ? ' is-over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <label htmlFor={inputId}>Choose a photo (PNG, JPEG or WebP, up to {formatBytes(LIMITS.maxUploadBytes)})</label>
        <input
          id={inputId}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            take(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
        <div className="ctl-hint">or drop it here</div>
      </div>
      {message && <p className="ctl-warn" role="alert">{message}</p>}
      {chosen && (
        <figure className="ctl-preview">
          <img
            src={chosen.url}
            alt={`Preview of ${chosen.name}`}
            onLoad={(e) => setDims(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight} px`)}
          />
          <figcaption className="ctl-hint">
            {chosen.name} · {formatBytes(chosen.size)}
            {dims ? ` · ${dims}` : ''}
          </figcaption>
        </figure>
      )}
      <p className="ctl-hint">
        Photo to 3D is not available yet. Your image stays in this browser; nothing is uploaded.
      </p>
      <button type="button" className="ctl-btn" disabled>
        Generate from image
      </button>
    </Section>
  );
}
