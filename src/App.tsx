/**
 * Application root. Owner: ART 1 (Compiler).
 *
 * This is the ONLY place where the real geometry engine, renderer and prompt
 * interpreter are wired into the UI (via StudioDeps).
 */
import { StudioApp } from './components/StudioApp';
import { createRuleBasedInterpreter } from './ai';
import type { StudioDeps } from './contracts/types';
import { geometryEngine } from './geometry';
import { createRenderer } from './rendering';
import { createGenerateClient, WORKER_FAILED } from './workers/generateClient';

// The interpreter starts from the real engine's default flowers, so prompts that do not
// mention a colour or size get the same look as the Generate panel.
const interpreter = createRuleBasedInterpreter({
  flower: (kind) => geometryEngine.defaultFlowerParams(kind),
  bouquet: () => geometryEngine.defaultBouquetParams(),
});

// Generation runs in a Web Worker when the browser has one; if the worker fails we compute on the page.
const generateInWorker = createGenerateClient();
const geometry: StudioDeps['geometry'] = {
  ...geometryEngine,
  generateAsync: generateInWorker
    ? (request) =>
        generateInWorker(request).catch((e: unknown) => {
          if (e instanceof Error && e.message === WORKER_FAILED) return geometryEngine.generate(request);
          throw e;
        })
    : undefined,
};

// Module-level so the object identity is stable across renders (the UI keys effects on it).
const deps: StudioDeps = {
  geometry,
  createRenderer,
  interpreter,
};

export function App() {
  return <StudioApp deps={deps} />;
}
