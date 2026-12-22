/** Six example buttons. Each sets a full request and a render mode. */
import type {
  GenerationRequest,
  GeometryEngine,
  RenderStyle,
} from '../contracts/types';
import { fitDensityToBudget } from '../ai/budget';
import { availableExamples } from './examples';
import { Section } from './fields';

export function ExamplesGallery(props: {
  geometry: Pick<GeometryEngine, 'defaultFlowerParams' | 'defaultBouquetParams' | 'estimatePointCount' | 'validate'>;
  onApply: (request: GenerationRequest) => void;
  onApplyStyle: (patch: Partial<RenderStyle>) => void;
}) {
  const { geometry } = props;
  return (
    <Section title="Examples">
      <div className="ctl-grid2">
        {availableExamples(geometry).map((ex) => (
          <button
            key={ex.id}
            type="button"
            className="ctl-btn"
            onClick={() => {
              const built = ex.build(geometry);
              props.onApply(fitDensityToBudget(built, (r) => geometry.estimatePointCount(r)).request);
              props.onApplyStyle({ mode: ex.mode });
            }}
          >
            {ex.label}
          </button>
        ))}
      </div>
    </Section>
  );
}
