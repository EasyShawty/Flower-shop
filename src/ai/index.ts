/**
 * Prompt interpretation (ART 4). The rule-based interpreter needs no network and no keys.
 * An LLM-based interpreter can be added later by implementing the same PromptInterpreter.
 */
import type { PromptInterpreter } from '../contracts/types';
import { BUILT_IN_DEFAULTS, type InterpreterDefaults } from './defaults';
import { parsePrompt } from './parsePrompt';

export { parsePrompt } from './parsePrompt';
export { fitDensityToBudget } from './budget';
export { applyParseResult, type ApplyIO } from './applyResult';
export type { InterpreterDefaults } from './defaults';

/** Pass geometry-based defaults (e.g. from the real engine) to start from its default flowers. */
export function createRuleBasedInterpreter(
  defaults: InterpreterDefaults = BUILT_IN_DEFAULTS,
): PromptInterpreter {
  return {
    name: 'rule-based',
    async interpret(text, signal) {
      if (signal?.aborted) {
        const err = new Error('Interpretation aborted');
        err.name = 'AbortError';
        throw err;
      }
      return parsePrompt(text, defaults);
    },
  };
}

export const ruleBasedInterpreter: PromptInterpreter = createRuleBasedInterpreter();
