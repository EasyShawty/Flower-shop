/** Words mode controls: word list editor, word size and density. Shown only in Words mode. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { RenderStyle } from '../contracts/types';
import { WORD_LIMITS, WORD_RANGES } from './constants';
import { SliderField } from './fields';
import { parseSentence } from './words';

export function WordsPanel(props: {
  style: Pick<RenderStyle, 'words' | 'wordSize' | 'wordDensity'>;
  updateStyle: (patch: Partial<RenderStyle>) => void;
}) {
  const { style: s, updateStyle } = props;
  const id = useId();
  const hintId = `${id}-hint`;
  const [draft, setDraft] = useState(() => s.words.join(' '));
  const applied = useRef(s.words.join('\u0000'));

  // Follow outside changes (reset, undo, share link) without touching what is being typed.
  useEffect(() => {
    const key = s.words.join('\u0000');
    if (key !== applied.current) {
      applied.current = key;
      setDraft(s.words.join(' '));
    }
  }, [s.words]);

  const parsed = useMemo(() => parseSentence(draft), [draft]);

  const onChange = (text: string) => {
    setDraft(text);
    const r = parseSentence(text);
    if (r.words.length === 0) return; // keep the last good list in the renderer
    applied.current = r.words.join('\u0000');
    updateStyle({ words: r.words });
  };

  const notes: string[] = [];
  if (parsed.words.length === 0) notes.push('Type at least one word.');
  if (parsed.capped) notes.push(`Only the first ${WORD_LIMITS.maxWords} of ${parsed.total} words are used.`);
  if (parsed.shortened > 0) notes.push(`${parsed.shortened} long word(s) cut to ${WORD_LIMITS.maxWordLength} characters.`);

  return (
    <div className="ctl-words">
      <div className="ctl-field">
        <label htmlFor={id}>Your own sentence</label>
        <textarea
          id={id}
          rows={3}
          placeholder="Type something sweet…"
          value={draft}
          aria-describedby={hintId}
          onChange={(e) => onChange(e.currentTarget.value)}
          className="ctl-textarea"
        />
        <div id={hintId} className="ctl-hint" aria-live="polite">
          {parsed.words.length} of {WORD_LIMITS.maxWords} words · up to 2 flowers, so letters stay clear
          {notes.length > 0 ? ` · ${notes.join(' ')}` : ''}
        </div>
      </div>
      <SliderField
        label="Word size"
        value={s.wordSize}
        range={WORD_RANGES.wordSize}
        onChange={(wordSize) => updateStyle({ wordSize })}
      />
      <SliderField
        label="Word density"
        value={s.wordDensity}
        range={WORD_RANGES.wordDensity}
        onChange={(wordDensity) => updateStyle({ wordDensity })}
      />
    </div>
  );
}
