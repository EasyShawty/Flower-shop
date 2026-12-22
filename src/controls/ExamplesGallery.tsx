/** Six example buttons. Each sets a full request and a render mode. */
import type {
  GenerationRequest,
  GeometryEngine,
  RenderStyle,
} from '../contracts/types';
import { fitDensityToBudget } from '../ai/budget';
import { availableExamples, type StudioExample } from './examples';
import { Section } from './fields';

/** The example's petal colour, shown as a dot on its button. */
function dotColour(ex: StudioExample, g: Parameters<StudioExample['build']>[0]): string {
  try {
    const r = ex.build(g);
    return r.type === 'flower' ? r.flower.colorPrimary : r.bouquet.template.colorPrimary;
  } catch {
    return 'transparent';
  }
}

export function ExamplesGallery(props: {
  geometry: Pick<GeometryEngine, 'defaultFlowerParams' | 'defaultBouquetParams' | 'estimatePointCount' | 'validate'>;
  onApply: (request: GenerationRequest) => void;
  onApplyStyle: (patch: Partial<RenderStyle>) => void;
}) {
  const { geometry } = props;
  return (
    <Section title="Examples">
      <div className="ctl-strip">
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
            <span className="ctl-dot" aria-hidden="true" style={{ background: dotColour(ex, geometry) }} />
            {ex.label}
          </button>
        ))}
      </div>
    </Section>
  );
}
