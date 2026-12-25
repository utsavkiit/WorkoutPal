import { BACK_PARTS, FRONT_PARTS, SourcePart } from './sourceParts';
import { MuscleId } from '../types';

export type BodySide = 'front' | 'back';
export const BODY_VIEWBOX: Record<BodySide, string> = { front: '0 0 724 1448', back: '724 0 724 1448' };
export const BODY_ASPECT = 724 / 1448;

export interface ClipRect { x: number; y: number; width: number; height: number }
export interface RegionPath { d: string; clip?: ClipRect }
export interface BodyRegion { muscle: MuscleId; paths: RegionPath[] }
export interface BodyGeometry { viewBox: string; regions: BodyRegion[]; silhouette: string[] }

const FULL_H = 1448;
const slugMap: Record<BodySide, Record<string, MuscleId>> = {
  front: { chest: 'chest', obliques: 'obliques', abs: 'abs', biceps: 'biceps', triceps: 'triceps', trapezius: 'traps', quadriceps: 'quads', calves: 'calves', forearm: 'forearms' },
  back: { trapezius: 'traps', deltoids: 'delt_rear', triceps: 'triceps', 'lower-back': 'lower_back', forearm: 'forearms', gluteal: 'glutes', hamstring: 'hamstrings', calves: 'calves' },
};
const SILHOUETTE = new Set(['head', 'hair', 'neck', 'hands', 'feet', 'ankles', 'knees', 'tibialis', 'adductors']);

function build(side: BodySide, parts: SourcePart[]): BodyGeometry {
  const byMuscle = new Map<MuscleId, RegionPath[]>();
  const add = (m: MuscleId, p: RegionPath) => byMuscle.set(m, [...(byMuscle.get(m) ?? []), p]);
  const silhouette: string[] = [];
  for (const part of parts) {
    const muscle = slugMap[side][part.slug];
    if (muscle) { part.paths.forEach(d => add(muscle, { d })); continue; }
    if (SILHOUETTE.has(part.slug)) { silhouette.push(...part.paths); continue; }
    if (side === 'front' && part.slug === 'deltoids') {
      // Source has one deltoid per shoulder. Split each cap at its horizontal midpoint:
      // the half nearest the chest is the anterior (front) deltoid, the outer half the lateral deltoid.
      const caps = [{ d: part.paths[0], mid: 236.5, innerIsRight: true, x0: 195, x1: 278 }, { d: part.paths[1], mid: 491.5, innerIsRight: false, x0: 450, x1: 533 }];
      for (const c of caps) {
        const left = { x: c.x0 - 2, y: 0, width: c.mid - c.x0 + 2, height: FULL_H }, right = { x: c.mid, y: 0, width: c.x1 - c.mid + 2, height: FULL_H };
        add('delt_front', { d: c.d, clip: c.innerIsRight ? right : left });
        add('delt_lateral', { d: c.d, clip: c.innerIsRight ? left : right });
      }
      continue;
    }
    if (side === 'back' && part.slug === 'upper-back') {
      // Source "upper-back" has six pieces: two large wing shapes (indices 1 and 5) are the lats; the four smaller scapular pieces are the upper back.
      part.paths.forEach((d, i) => add(i === 1 || i === 5 ? 'lats' : 'upper_back', { d }));
      continue;
    }
    throw new Error(`Unhandled body part ${side}:${part.slug}`);
  }
  return { viewBox: BODY_VIEWBOX[side], regions: [...byMuscle.entries()].map(([muscle, paths]) => ({ muscle, paths })), silhouette };
}

export const BODY: Record<BodySide, BodyGeometry> = { front: build('front', FRONT_PARTS), back: build('back', BACK_PARTS) };
/** Which side best shows each muscle; used to flip the view when a muscle is selected elsewhere. */
export const PREFERRED_SIDE: Record<MuscleId, BodySide> = (() => {
  const out = {} as Record<MuscleId, BodySide>;
  for (const side of ['back', 'front'] as const) for (const r of BODY[side].regions) out[r.muscle] = side;
  return out;
})();
