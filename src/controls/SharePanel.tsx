/** "Copy link": request + render settings in the address hash (#s=...). Not the camera. */
import { useEffect, useRef, useState } from 'react';
import type { GenerationRequest, RenderStyle } from '../contracts/types';
import { COPIED_MS } from './constants';
import { ButtonField, Section } from './fields';
import { buildShareUrl } from './shareLink';

export function ShareLink(props: { request: GenerationRequest; style: RenderStyle }) {
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(id);
  }, [copied]);

  // Clipboard not available: show the link selected so it can be copied by hand.
  useEffect(() => {
    if (manualUrl) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [manualUrl]);

  async function copy() {
    const url = buildShareUrl(window.location.origin, window.location.pathname, {
      request: props.request,
      style: props.style,
    });
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard API not available');
      }
      await navigator.clipboard.writeText(url);
      setManualUrl(null);
      setCopied(true);
    } catch {
      setCopied(false);
      setManualUrl(url);
    }
  }

  return (
    <Section title="Share">
      <ButtonField label={copied ? 'Copied' : 'Copy link'} onClick={() => void copy()} />
      <div aria-live="polite" className="ctl-hint">
        {copied ? 'Link copied.' : ''}
      </div>
      {manualUrl && (
        <div className="ctl-field">
          <label htmlFor="studio-share-url">Copy this link (Ctrl+C)</label>
          <input
            id="studio-share-url"
            ref={inputRef}
            type="text"
            readOnly
            value={manualUrl}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </Section>
  );
}
