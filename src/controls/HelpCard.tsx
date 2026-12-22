/** First-visit help card: five short tips. "Got it" closes it (the caller remembers that). */
import { useEffect, useId, useRef } from 'react';
import { HELP_TIPS } from './help';

export function HelpCard(props: { onClose: () => void }) {
  const titleId = useId();
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    button.current?.focus();
  }, []);
  return (
    <div className="studio-help" role="dialog" aria-modal="false" aria-labelledby={titleId}>
      <h2 id={titleId}>Quick tips</h2>
      <ol>
        {HELP_TIPS.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ol>
      <button ref={button} type="button" className="ctl-btn" onClick={props.onClose}>
        Got it
      </button>
    </div>
  );
}
