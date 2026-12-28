import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { getMobilityProgress, getMobilityRun } from '../data/database';
import { MobilityProgress } from './model';
import { MobilityRun } from './run';

export interface MobilityState { progress: MobilityProgress | null; run: MobilityRun | null }

/** This week's mobility plan and the session in progress. Null until loaded. */
export function useMobility(): MobilityState | null {
  const { revision } = useApp();
  const [state, setState] = useState<MobilityState | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([getMobilityProgress(), getMobilityRun()])
      .then(([progress, run]) => { if (alive) setState({ progress, run }); })
      .catch((error: unknown) => console.warn('[mobility] load failed:', error));
    return () => { alive = false; };
  }, [revision]);
  return state;
}
