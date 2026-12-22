/**
 * Prompt bar (ART 4, part 3): text box + Generate button.
 * Calls interpreter.interpret(text), keeps the scene under the point budget, hands the request to
 * onApply (setRequest), applies any render settings from the prompt and shows the warnings.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { GenerationRequest, PromptInterpreter, RenderStyle } from '../contracts/types';
import { applyParseResult } from '../ai/applyResult';
import { Section } from './fields';

export function PromptBar(props: {
  interpreter: PromptInterpreter;
  estimatePointCount: (request: GenerationRequest) => number;
  onApply: (request: GenerationRequest) => void;
  /** Applies render settings found in the prompt ("in ascii"). Keeps the mode if refused. */
  onApplyStyle: (patch: Partial<RenderStyle>) => void;
}) {
  const { interpreter, estimatePointCount, onApply, onApplyStyle } = props;
  const id = useId();
  const hintId = `${id}-hint`;
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function run() {
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setPending(true);
    setError(null);
    try {
      const result = await interpreter.interpret(text, ctl.signal);
      if (ctl.signal.aborted) return;
      setWarnings(
        applyParseResult(result, {
          setRequest: onApply,
          updateStyle: onApplyStyle,
          estimatePointCount,
        }),
      );
    } catch (e) {
      if (ctl.signal.aborted) return;
      setWarnings([]);
      setError(`Could not read the prompt: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (!ctl.signal.aborted) setPending(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void run();
    }
  };

  return (
    <Section title="Prompt">
      <form onSubmit={submit}>
        <div className="ctl-field">
          <label htmlFor={id}>Describe your flower</label>
          <textarea
            id={id}
            rows={3}
            value={text}
            placeholder="e.g. a bouquet of seven pink roses with curved stems"
            aria-describedby={hintId}
            onChange={(e) => setText(e.currentTarget.value)}
            onKeyDown={onKeyDown}
            style={{
              display: 'block', width: '100%', minHeight: 60, marginTop: 4, padding: 8,
              border: '1px solid #2c3050', borderRadius: 6, background: '#0b0c14',
              color: 'inherit', font: 'inherit', resize: 'vertical',
            }}
          />
          <div id={hintId} className="ctl-hint">Ctrl+Enter also generates.</div>
        </div>
        <button type="submit" className="ctl-btn" disabled={pending}>
          {pending ? 'Generating…' : 'Generate'}
        </button>
      </form>
      <div aria-live="polite">
        {error && <p className="ctl-warn">{error}</p>}
        {warnings.length > 0 && (
          <ul className="ctl-warn" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}
