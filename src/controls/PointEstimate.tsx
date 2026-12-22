/** Estimated point count with a warning above LIMITS.defaultTargetPoints. */
import { LIMITS } from '../contracts/types';

export function PointEstimate({ count }: { count: number }) {
  const over = count > LIMITS.defaultTargetPoints;
  return (
    <div className="ctl-estimate">
      <div className="ctl-row">
        <span>Estimated points</span>
        <strong>~{count.toLocaleString()}</strong>
      </div>
      {over && (
        <p className="ctl-warn" role="status">
          Above {LIMITS.defaultTargetPoints.toLocaleString()} points: rendering may be slow. Lower the
          point density or the flower count.
        </p>
      )}
    </div>
  );
}
