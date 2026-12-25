import { dayLabels } from './dayLabel';
import { PlanProgress } from './model';

export type PlateState = 'done' | 'next' | 'todo';
export interface Plate { id: string; label: string; state: PlateState }

/** One plate per plan day, in plan order, labelled with a name short enough to fit under it. */
export function weekPlates({ plan, completedDayIds, nextDayId }: Pick<PlanProgress, 'plan' | 'completedDayIds' | 'nextDayId'>): Plate[] {
  const labels = dayLabels(plan.days.map((day) => day.name));
  return plan.days.map((day, index) => ({
    id: day.id,
    label: labels[index],
    state: completedDayIds.includes(day.id) ? 'done' : day.id === nextDayId ? 'next' : 'todo',
  }));
}

export function weekBarSummary(plates: Plate[]): string {
  const done = plates.filter((plate) => plate.state === 'done').length;
  const next = plates.findIndex((plate) => plate.state === 'next');
  return `${done} of ${plates.length} planned days done${next >= 0 ? `. Day ${next + 1} is next` : ''}`;
}
