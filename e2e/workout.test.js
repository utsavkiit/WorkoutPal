const { device, element, by, expect, waitFor } = require('detox');

const { execFileSync } = require('node:child_process');
const path = require('node:path');
function pendingFoodWrites() {
  const container = execFileSync('xcrun', ['simctl', 'get_app_container', device.id, 'com.utsavmehta.workoutpal', 'data'], { encoding: 'utf8' }).trim();
  const rows = execFileSync('sqlite3', ['-json', path.join(container, 'Documents/SQLite/workoutpal.db'), "SELECT entity, json_extract(payload,'$.deleted_at') AS deleted_at, json_extract(payload,'$.confidence') AS confidence FROM outbox WHERE entity IN ('food','food_log_entry')"], { encoding: 'utf8' });
  return JSON.parse(rows || '[]');
}

// Mobility plans are written outside the app, so put one where a sync would. Signed out, plans belong to ''.
function saveMobilityPlan() {
  const id = '93000000-0000-4000-8000-000000000001';
  const plan = { version: 1, id, name: 'Hips week', rationale: '', timezone: 'America/New_York', effectiveWeek: '2026-12-21', createdAt: '2026-12-21T12:00:00.000Z', sessions: [
    { id: 's1', name: 'Hips and back', moves: [{ moveId: 'deep-squat-hold', sets: 1, seconds: 5 }, { moveId: 'cat-cow', sets: 2, reps: 10 }] },
    { id: 's2', name: 'Ankles', moves: [{ moveId: 'calf-stretch', sets: 1, seconds: 45 }] },
  ] };
  const container = execFileSync('xcrun', ['simctl', 'get_app_container', device.id, 'com.utsavmehta.workoutpal', 'data'], { encoding: 'utf8' }).trim();
  execFileSync('sqlite3', [path.join(container, 'Documents/SQLite/workoutpal.db'), `INSERT INTO mobility_plans VALUES ('${id}','','${JSON.stringify(plan)}')`]);
}

const visible = async (target) => waitFor(target).toBeVisible().withTimeout(15000);

async function launch() {
  await device.launchApp({ newInstance: true, permissions: { notifications: 'NO' } });
  await visible(element(by.id('screen-today-title')));
}

async function startAndLogSet() {
  await element(by.text('Start an empty workout')).tap();
  await element(by.text('Add exercise')).tap();
  await element(by.id('exercise-search')).replaceText('Barbell Bench Press');
  await element(by.label('Select Barbell Bench Press')).tap();
  await visible(element(by.label('Set 1 weight')));
  await element(by.label('Set 1 weight')).replaceText('135');
  await element(by.label('Set 1 reps')).replaceText('8');
  await element(by.label('Complete set')).atIndex(0).tap();
  await visible(element(by.label('Mark set incomplete')));
  await element(by.text('Skip')).tap();
}

// Coach has no tab; its reviews open from Progress.
async function openCoach() {
  await element(by.id('tab-progress')).tap();
  await visible(element(by.id('open-coach')));
  await element(by.id('open-coach')).tap();
}

async function openHistory(name = 'Quick Workout') {
  await element(by.id('tab-progress')).tap();
  await visible(element(by.text(name)));
  await element(by.text(name)).tap();
  await visible(element(by.text('Workout details')));
}

async function assertLoggedSet(weight = '135 lb', reps = '8') {
  await expect(element(by.text('Barbell Bench Press'))).toBeVisible();
  await expect(element(by.text(weight))).toBeVisible();
  await expect(element(by.text(reps))).toBeVisible();
}

describe('Local workout persistence', () => {
  beforeEach(async () => {
    // Reinstall clears only this simulator app's sandbox, including SQLite.
    await device.uninstallApp();
    await device.installApp();
    await launch();
  });

  it('logs a set, finishes, and preserves history after process restart', async () => {
    await startAndLogSet();
    await element(by.id('finish-workout')).tap();
    await openHistory();
    await assertLoggedSet();
    await device.terminateApp();
    await launch();
    await expect(element(by.id('resume-workout'))).not.toExist();
    await openHistory();
    await assertLoggedSet();
  });

  it('fills in recommended reps and weight from the last workout and charts progress', async () => {
    const start = async () => {
      await element(by.id('tab-today')).tap();
      await element(by.text('Start an empty workout')).tap();
      await element(by.text('Add exercise')).tap();
      await element(by.id('exercise-search')).replaceText('Barbell Bench Press');
      await element(by.label('Select Barbell Bench Press')).tap();
      await visible(element(by.label('Set 1 weight')));
    };
    await start();
    // Nothing logged yet: a rep range, but no invented weight to complete by accident.
    await expect(element(by.label('Set 1 reps'))).toHaveText('8');
    await expect(element(by.text('8–12 reps')).atIndex(0)).toBeVisible();
    await element(by.label('Complete set')).atIndex(0).tap();
    await visible(element(by.text('Enter weight and reps first')));
    await element(by.text('OK')).tap();
    await element(by.label('Progress for Barbell Bench Press')).tap();
    await visible(element(by.id('progress-empty-Barbell Bench Press')));
    await element(by.label('Progress for Barbell Bench Press')).tap();
    await element(by.label('Set 1 weight')).replaceText('130');
    await element(by.label('Set 1 more weight')).tap();
    await expect(element(by.label('Set 1 weight'))).toHaveText('135');
    await element(by.label('Set 1 more reps')).tap();
    await element(by.label('Set 1 more reps')).tap();
    await element(by.label('Set 1 fewer reps')).tap();
    await expect(element(by.label('Set 1 reps'))).toHaveText('9');
    // A stepped value is saved before the set is completed.
    await device.terminateApp();
    await launch();
    await element(by.id('resume-workout')).tap();
    await visible(element(by.label('Set 1 weight')));
    await expect(element(by.label('Set 1 weight'))).toHaveText('135');
    await expect(element(by.label('Set 1 reps'))).toHaveText('9');
    await element(by.label('Complete set')).atIndex(0).tap();
    await element(by.text('Skip')).tap();
    await element(by.id('finish-workout')).tap();
    await visible(element(by.id('screen-progress-title')));

    // The top of the 7 to 9 range was reached, so the next workout is one step heavier.
    await start();
    await expect(element(by.label('Set 1 weight'))).toHaveText('140');
    await expect(element(by.label('Set 1 reps'))).toHaveText('7');
    await expect(element(by.text('135–140 lb')).atIndex(0)).toBeVisible();
    await expect(element(by.text('7–9 reps')).atIndex(0)).toBeVisible();
    await element(by.label('Progress for Barbell Bench Press')).tap();
    await visible(element(by.id('progress-chart-Barbell Bench Press')));
  });

  it('recovers an active workout and saves history corrections across restart', async () => {
    await startAndLogSet();
    await device.terminateApp();
    await launch();
    await element(by.id('resume-workout')).tap();
    await expect(element(by.label('Set 1 weight'))).toHaveText('135');
    await expect(element(by.label('Set 1 reps'))).toHaveText('8');
    await expect(element(by.label('Mark set incomplete'))).toBeVisible();
    await element(by.label('Mark set incomplete')).tap();
    await visible(element(by.label('Complete set')).atIndex(0));
    await device.terminateApp();
    await launch();
    await element(by.id('resume-workout')).tap();
    await expect(element(by.label('Complete set')).atIndex(0)).toBeVisible();
    await element(by.label('Complete set')).atIndex(0).tap();
    await visible(element(by.label('Mark set incomplete')));
    await element(by.text('Skip')).tap();
    await element(by.id('finish-workout')).tap();
    await openHistory();
    await element(by.label('Edit')).tap();
    await element(by.label('Workout name')).replaceText('Discard this edit');
    await element(by.label('Cancel edit')).tap();
    await expect(element(by.text('Quick Workout'))).toBeVisible();
    await expect(element(by.text('Discard this edit'))).not.toExist();
    await element(by.label('Edit')).tap();
    await element(by.label('Workout name')).replaceText('E2E corrected workout');
    await element(by.label('Barbell Bench Press set 1 weight')).replaceText('140');
    await element(by.label('Barbell Bench Press set 1 reps')).replaceText('10');
    await element(by.label('Save')).tap();
    await visible(element(by.text('Workout details')));
    await assertLoggedSet('140 lb', '10');
    await device.terminateApp();
    await launch();
    await openHistory('E2E corrected workout');
    await assertLoggedSet('140 lb', '10');
  });

  it('accepts a Coach routine and starts its saved workout', async () => {
    await openCoach();
    await visible(element(by.label('Review routine recommendation: Coach Full Body')));
    await element(by.label('Review routine recommendation: Coach Full Body')).tap();
    await visible(element(by.text('Recommended routine')));
    await element(by.text('Accept and add routine')).tap();
    await visible(element(by.text('Start recommended workout')));
    await element(by.text('Start recommended workout')).tap();
    await visible(element(by.text('Coach Full Body')));
    await expect(element(by.text('Barbell Bench Press'))).toBeVisible();
    await waitFor(element(by.text('Barbell Row'))).toBeVisible().whileElement(by.id('workout-scroll')).scroll(200, 'down');
    await device.terminateApp();
    await launch();
    await element(by.id('resume-workout')).tap();
    await expect(element(by.text('Coach Full Body'))).toBeVisible();
    await expect(element(by.text('Barbell Bench Press'))).toBeVisible();
    await element(by.id('finish-workout')).tap();
    await visible(element(by.text('Not finished')));
    await expect(element(by.text('Complete at least one set before finishing.'))).toBeVisible();
    await element(by.text('OK')).tap();
  });

  it('adopts a weekly plan, resumes it after restart, and advances only after completion', async () => {
    await element(by.id('tab-train')).tap();
    await waitFor(element(by.text('Recommendation history'))).toBeVisible().whileElement(by.id('weekly-plan-scroll')).scroll(200, 'down');
    await element(by.text('Recommendation history')).tap();
    await element(by.text('View recommendation')).tap();
    await waitFor(element(by.id('accept-weekly-plan'))).toBeVisible().whileElement(by.id('plan-recommendation-scroll')).scroll(300, 'down');
    await element(by.id('accept-weekly-plan')).tap();
    await visible(element(by.text('Open Plan')));
    await element(by.text('Open Plan')).tap();
    await visible(element(by.text('0 of 3 workouts completed this week')));
    await expect(element(by.text('Barbell Bench Press · 1 sets · 5–7 reps')).atIndex(0)).toBeVisible();
    await element(by.id('start-plan-day-1')).tap();
    await visible(element(by.label('Set 1 weight')));
    // The coach's rep range fills the box. The fixture has no logged sets, so it has no weight.
    await expect(element(by.text("Weighted · Coach's reps"))).toBeVisible();
    await expect(element(by.label('Set 1 reps'))).toHaveText('5');
    await expect(element(by.text('5–7 reps'))).toBeVisible();
    await device.terminateApp();
    await launch();
    await element(by.id('resume-workout')).tap();
    await element(by.id('finish-workout')).tap();
    await visible(element(by.text('Complete at least one set before finishing.')));
    await element(by.text('OK')).tap();
    await element(by.label('Set 1 weight')).replaceText('100');
    await element(by.label('Set 1 reps')).replaceText('5');
    await element(by.label('Complete set')).tap();
    await element(by.text('Skip')).tap();
    await element(by.id('finish-workout')).tap();
    await element(by.id('tab-train')).tap();
    await visible(element(by.text('1 of 3 workouts completed this week')));
    await device.terminateApp();
    await launch();
    await visible(element(by.text('1 of 3 planned workouts completed')));
    await expect(element(by.id('start-next-workout'))).toBeVisible();
    await expect(element(by.id('resume-workout'))).not.toExist();
    await element(by.id('tab-progress')).tap();
    await openHistory('Strength 1');
    await element(by.label('Delete workout')).tap();
    await element(by.text('Delete')).tap();
    await element(by.id('tab-train')).tap();
    await visible(element(by.text('0 of 3 workouts completed this week')));
    await expect(element(by.id('start-plan-day-1'))).toBeVisible();
  });

  it('builds a manual weekly plan and keeps a replacement scheduled for next week', async () => {
    await openCoach();
    await element(by.label('Review routine recommendation: Coach Full Body')).tap();
    await element(by.text('Accept and add routine')).tap();
    await waitFor(element(by.text('View saved workouts'))).toBeVisible().whileElement(by.id('routine-proposal-scroll')).scroll(250, 'down');
    await element(by.text('View saved workouts')).tap();
    await visible(element(by.text('Saved workouts')));
    await element(by.text('Back to Train')).tap();
    await element(by.id('build-weekly-plan')).tap();
    await element(by.id('plan-name')).replaceText('My strength week');
    await element(by.id('plan-name')).tapReturnKey();
    await element(by.id('add-plan-workout-0')).tap();
    await element(by.id('add-plan-workout-0')).tap();
    await waitFor(element(by.id('save-weekly-plan'))).toBeVisible().whileElement(by.id('plan-builder-scroll')).scroll(250, 'down');
    await element(by.id('save-weekly-plan')).tap();
    await visible(element(by.text('0 of 2 workouts completed this week')));
    await waitFor(element(by.id('build-weekly-plan'))).toBeVisible().whileElement(by.id('weekly-plan-scroll')).scroll(300, 'down');
    await element(by.id('build-weekly-plan')).tap();
    await element(by.id('plan-name')).replaceText('Next strength week');
    await element(by.id('plan-name')).tapReturnKey();
    await element(by.id('add-plan-workout-0')).tap();
    await element(by.id('save-weekly-plan')).tap();
    await visible(element(by.text('My strength week')));
    await waitFor(element(by.text('Next week: Next strength week'))).toBeVisible().whileElement(by.id('weekly-plan-scroll')).scroll(300, 'down');
    await device.terminateApp();
    await launch();
    await visible(element(by.text('My strength week')));
    await expect(element(by.text('0 of 2 planned workouts completed'))).toBeVisible();
  });

  it('credits a Saved workout toward the weekly total without advancing plan days', async () => {
    // Accept the Coach routine so a saved workout exists.
    await openCoach();
    await visible(element(by.label('Review routine recommendation: Coach Full Body')));
    await element(by.label('Review routine recommendation: Coach Full Body')).tap();
    await visible(element(by.text('Recommended routine')));
    await element(by.text('Accept and add routine')).tap();
    await waitFor(element(by.text('View saved workouts'))).toBeVisible().whileElement(by.id('routine-proposal-scroll')).scroll(250, 'down');
    await element(by.text('View saved workouts')).tap();
    await visible(element(by.text('Saved workouts')));

    // Build a four-day plan from that routine.
    await element(by.text('Back to Train')).tap();
    await element(by.id('build-weekly-plan')).tap();
    await element(by.id('plan-name')).replaceText('Four day week');
    await element(by.id('plan-name')).tapReturnKey();
    await element(by.id('add-plan-workout-0')).tap();
    await element(by.id('add-plan-workout-0')).tap();
    await element(by.id('add-plan-workout-0')).tap();
    await element(by.id('add-plan-workout-0')).tap();
    await waitFor(element(by.id('save-weekly-plan'))).toBeVisible().whileElement(by.id('plan-builder-scroll')).scroll(300, 'down');
    await element(by.id('save-weekly-plan')).tap();
    await visible(element(by.text('0 of 4 workouts completed this week')));
    await expect(element(by.text('Full')).atIndex(0)).toExist();

    // Complete a Saved workout launched outside a plan day.
    await element(by.id('tab-today')).tap();
    await element(by.label('Choose a workout')).tap();
    await visible(element(by.text('Saved workouts')));
    await element(by.label('Routine options for Coach Full Body')).tap();
    await element(by.text('Start workout')).tap();
    await visible(element(by.label('Set 1 weight')).atIndex(0));
    await element(by.label('Set 1 weight')).atIndex(0).replaceText('135');
    await element(by.label('Set 1 reps')).atIndex(0).replaceText('8');
    await element(by.label('Complete set')).atIndex(0).tap();
    await visible(element(by.text('Skip')));
    await element(by.text('Skip')).tap();
    await element(by.id('finish-workout')).tap();

    // The weekly total credits it, but no specific day is complete.
    await element(by.id('tab-train')).tap();
    await visible(element(by.text('1 of 4 workouts completed this week')));
    await expect(element(by.id('start-plan-day-1'))).toBeVisible();
    await waitFor(element(by.text('Link to a plan day'))).toBeVisible().whileElement(by.id('weekly-plan-scroll')).scroll(500, 'down');

    // Link the unmatched workout to Day 1 (all days match, so explicit choice).
    await element(by.text('Link to a plan day')).tap();
    await element(by.text('Day 1: Coach Full Body')).tap();

    // Day 1 completes and Day 2 becomes next, while the weekly count stays honest.
    await waitFor(element(by.id('start-plan-day-2'))).toBeVisible().whileElement(by.id('weekly-plan-scroll')).scroll(600, 'up');
    // The count sits above the week bar, so it can still be off screen here.
    await waitFor(element(by.text('1 of 4 workouts completed this week'))).toBeVisible().whileElement(by.id('weekly-plan-scroll')).scroll(200, 'up');
  });

  it('renders personalized insights with evidence, charts, and reversible Not useful', async () => {
    // Today shows only the newest unread insight, as one line.
    await waitFor(element(by.id('today-insight'))).toBeVisible().whileElement(by.id('today-scroll')).scroll(200, 'down');
    await element(by.id('today-insight')).tap();
    await visible(element(by.id('screen-insights-title')));
    await visible(element(by.text('Your back squat is getting heavier')));
    await visible(element(by.text('Back squat progression')));
    await visible(element(by.text('25 lb')));

    // Evidence stays collapsed until requested. The card can start below the
    // fold on a small simulator, so reveal the control before tapping.
    await waitFor(element(by.text('Show evidence')).atIndex(0)).toBeVisible().whileElement(by.id('insights-feed')).scroll(200, 'down');
    await element(by.text('Show evidence')).atIndex(0).tap();
    await visible(element(by.text('Hide evidence')));
    await waitFor(element(by.text('exercise: Back Squat'))).toBeVisible().whileElement(by.id('insights-feed')).scroll(200, 'down');
    // Array evidence stays intact and renders as a compact comma-joined list.
    await waitFor(element(by.text('session ids: 11111111-1111-4111-8111-111111111111, 22222222-2222-4222-8222-222222222222'))).toBeVisible().whileElement(by.id('insights-feed')).scroll(200, 'down');

    // Not useful is acknowledged and reversible inline.
    await waitFor(element(by.text('Not useful')).atIndex(0)).toBeVisible().whileElement(by.id('insights-feed')).scroll(200, 'down');
    await element(by.text('Not useful')).atIndex(0).tap();
    await visible(element(by.text('Hidden from your feed')));
    await element(by.text('Undo')).atIndex(0).tap();
    await waitFor(element(by.text('Your back squat is getting heavier'))).toBeVisible().whileElement(by.id('insights-feed')).scroll(200, 'up');

    // Reading it clears the line on Today; Progress keeps the way back in.
    await waitFor(element(by.id('screen-insights-title'))).toBeVisible().whileElement(by.id('insights-feed')).scroll(500, 'up');
    await element(by.label('Back')).tap();
    await waitFor(element(by.id('today-insight'))).not.toExist().withTimeout(5000);
    await element(by.id('tab-progress')).tap();
    await element(by.id('view-all-insights')).tap();
    await visible(element(by.id('screen-insights-title')));
    await element(by.label('Back')).tap();
    await visible(element(by.id('screen-progress-title')));
  });

  it('keeps workout logging working alongside the insights feed', async () => {
    await element(by.id('start-empty-workout')).tap();
    await element(by.text('Add exercise')).tap();
    await element(by.id('exercise-search')).replaceText('Barbell Bench Press');
    await element(by.label('Select Barbell Bench Press')).tap();
    await visible(element(by.label('Set 1 weight')));
    await element(by.label('Set 1 weight')).replaceText('135');
    await element(by.label('Set 1 reps')).replaceText('8');
    await element(by.label('Complete set')).atIndex(0).tap();
    await element(by.text('Skip')).tap();
    await element(by.id('finish-workout')).tap();
    await element(by.id('tab-progress')).tap();
    await openHistory();
    await assertLoggedSet();
  });

  it('updates This week on Today and the workout list on Progress after finishing', async () => {
    await startAndLogSet();
    await element(by.id('finish-workout')).tap();
    // Finishing lands on Progress; Today is the regression surface.
    await element(by.id('tab-today')).tap();

    // Regression: a slow or failed history hydration used to leave the strip on
    // "Loading…" and the recent list empty forever.
    await visible(element(by.id('home-weekly-progress')));
    await expect(element(by.id('home-weekly-progress'))).toHaveText('1 workout completed this week');
    await element(by.id('tab-progress')).tap();
    await expect(element(by.text('Quick Workout'))).toBeVisible();
  });

  it('ticks off a matched warm-up and cool-down, keeps them after restart, and shows them in history', async () => {
    await startAndLogSet();
    await expect(element(by.id('warmUp-count'))).toHaveText('0 of 4');
    await element(by.id('warmUp-how-arm-circles')).tap();
    await visible(element(by.text('Where you should feel it')));
    await element(by.id('warmUp-how-arm-circles')).tap();
    await element(by.id('warmUp-march-in-place')).tap();
    await expect(element(by.id('warmUp-count'))).toHaveText('1 of 4');
    await device.terminateApp();
    await launch();
    await element(by.id('resume-workout')).tap();
    await visible(element(by.id('warmUp-count')));
    await expect(element(by.id('warmUp-count'))).toHaveText('1 of 4');
    for (const move of ['arm-circles', 'wall-slides', 'upper-back-rotation']) await element(by.id(`warmUp-${move}`)).tap();
    // The finished list folds away and can be opened again.
    await waitFor(element(by.id('warmUp-march-in-place'))).not.toExist().withTimeout(5000);
    await expect(element(by.id('warmUp-count'))).toHaveText('4 of 4');
    await waitFor(element(by.id('coolDown-chest-stretch'))).toBeVisible().whileElement(by.id('workout-scroll')).scroll(200, 'down');
    await element(by.id('coolDown-chest-stretch')).tap();
    await expect(element(by.id('coolDown-count'))).toHaveText('1 of 2');
    await element(by.id('finish-workout')).tap();
    await openHistory();
    await visible(element(by.text('Warm-up')));
    await expect(element(by.text('March in place'))).toBeVisible();
    await expect(element(by.text('Skipped'))).toExist();
  });

  it('runs a mobility session across a restart, saves it, and keeps it apart from workouts', async () => {
    await element(by.id('tab-train')).tap();
    await element(by.id('train-mobility')).tap();
    await visible(element(by.id('mobility-empty')));
    await device.terminateApp();
    saveMobilityPlan();
    await launch();
    await expect(element(by.id('next-mobility-name'))).toHaveText('Hips and back');
    await element(by.id('start-next-mobility')).tap();
    await visible(element(by.id('mobility-clock')));
    // The hold counts itself down and moves on to the drill.
    await visible(element(by.id('mobility-reps')));
    await expect(element(by.id('mobility-step'))).toHaveText('Set 1 of 2');
    await element(by.id('mobility-done')).tap();
    await expect(element(by.id('mobility-step'))).toHaveText('Set 2 of 2');
    await device.terminateApp();
    await launch();
    await expect(element(by.text('Resume mobility'))).toBeVisible();
    await element(by.id('start-next-mobility')).tap();
    await visible(element(by.id('mobility-reps')));
    await expect(element(by.id('mobility-step'))).toHaveText('Set 2 of 2');
    await element(by.id('mobility-skip')).tap();
    await visible(element(by.id('mobility-summary')));
    await expect(element(by.text('1 of 2 sets'))).toBeVisible();
    await element(by.id('save-mobility')).tap();
    await visible(element(by.id('screen-today-title')));
    await waitFor(element(by.id('next-mobility-name'))).toHaveText('Ankles').withTimeout(15000);
    await element(by.id('tab-train')).tap();
    await element(by.id('train-mobility')).tap();
    await visible(element(by.id('mobility-progress')));
    await expect(element(by.id('mobility-progress'))).toHaveText('1 of 2 sessions completed this week');
    await element(by.id('tab-progress')).tap();
    await element(by.id('progress-strength')).tap();
    await expect(element(by.label('Open history Hips and back'))).not.toExist();
    await element(by.id('progress-mobility')).tap();
    await element(by.label('Open history Hips and back')).tap();
    await visible(element(by.id('delete-mobility')));
    await element(by.id('delete-mobility')).tap();
    await element(by.text('Delete')).tap();
    await visible(element(by.id('screen-progress-title')));
    await waitFor(element(by.label('Open history Hips and back'))).not.toExist().withTimeout(15000);
  });

  it('has four tabs, with Settings on Today and Coach reviews, without chat, on Progress', async () => {
    for (const tab of ['today', 'train', 'food', 'progress']) await expect(element(by.id(`tab-${tab}`))).toBeVisible();
    await expect(element(by.id('tab-settings'))).not.toExist();
    await element(by.id('open-settings')).tap();
    await visible(element(by.id('screen-settings-title')));
    await element(by.label('Weight unit kg')).tap();
    await element(by.label('Back')).tap();
    await visible(element(by.id('screen-today-title')));
    await openCoach();
    await visible(element(by.text('WEEKLY REVIEW')));
    await expect(element(by.id('coach-chat-input'))).not.toExist();
    await expect(element(by.text('Chat'))).not.toExist();
    await element(by.label('Back')).tap();
    await visible(element(by.id('screen-progress-title')));
  });

  it('adds food from Today and shows the new total there', async () => {
    await expect(element(by.id('today-calories'))).toHaveText('0');
    await waitFor(element(by.id('today-add-food'))).toBeVisible().whileElement(by.id('today-scroll')).scroll(200, 'down');
    await element(by.id('today-add-food')).tap();
    await element(by.id('food-search')).replaceText('bananas raw');
    await visible(element(by.label('Select Bananas, raw')));
    await element(by.label('Select Bananas, raw')).tap();
    await visible(element(by.id('log-food')));
    await element(by.id('food-unit-grams')).tap();
    await element(by.id('food-quantity')).replaceText('225');
    await element(by.id('log-food')).tap();
    await visible(element(by.id('today-calories')));
    await expect(element(by.id('today-calories'))).toHaveText('200');
  });

  it('logs a USDA food by servings and grams, deletes with undo, and survives restart', async () => {
    await element(by.id('tab-food')).tap();
    await visible(element(by.id('screen-food-title')));
    await expect(element(by.id('food-total-calories'))).toHaveText('0 kcal');
    await element(by.id('add-food-breakfast')).tap();
    await element(by.id('food-search')).replaceText('bananas raw');
    await visible(element(by.label('Select Bananas, raw')));
    await element(by.label('Select Bananas, raw')).tap();
    await visible(element(by.id('log-food')));
    await element(by.id('food-quantity')).replaceText('2');
    await expect(element(by.id('log-food-calories'))).toHaveText('401 kcal');
    await element(by.id('food-unit-grams')).tap();
    await element(by.id('food-quantity')).replaceText('225');
    await expect(element(by.id('log-food-calories'))).toHaveText('200 kcal');
    // The first drag also closes the keyboard, so the form can reach its end before the button counts as visible.
    await element(by.id('log-food-scroll')).scrollTo('bottom', 0.5, 0.3);
    await visible(element(by.id('food-confidence-medium')));
    await element(by.id('food-confidence-medium')).tap();
    await element(by.id('log-food')).tap();
    await visible(element(by.id('screen-food-title')));
    await expect(element(by.id('food-total-calories'))).toHaveText('200 kcal');
    await expect(element(by.text('Bananas, raw'))).toBeVisible();

    await device.terminateApp();
    await launch();
    await element(by.id('tab-food')).tap();
    await expect(element(by.id('food-total-calories'))).toHaveText('200 kcal');

    await expect(element(by.label('Medium confidence in Bananas, raw'))).toBeVisible();
    await element(by.id('entry-confidence-medium')).tap();
    await element(by.text('Low')).tap();
    await visible(element(by.id('entry-confidence-low')));

    await element(by.label('Delete Bananas, raw')).tap();
    await expect(element(by.id('food-total-calories'))).toHaveText('0 kcal');
    await element(by.id('undo-delete-food')).tap();
    await expect(element(by.id('food-total-calories'))).toHaveText('200 kcal');
    if (!pendingFoodWrites().some(row => row.entity === 'food_log_entry' && row.deleted_at === null && row.confidence === 'low')) throw new Error('Undo must leave a durable cloud snapshot');
    await element(by.id('food-prev-day')).tap();
    await expect(element(by.id('food-total-calories'))).toHaveText('0 kcal');
  });

  it('sets daily goals in the weekly review and tracks food against them after restart', async () => {
    await openCoach();
    await visible(element(by.id('open-nutrition-goals')));
    await element(by.id('open-nutrition-goals')).tap();
    await visible(element(by.id('goal-calories')));
    await element(by.id('goal-calories')).replaceText('0');
    await element(by.id('save-goals')).tap();
    await visible(element(by.id('goals-error')));
    await element(by.id('goal-calories')).replaceText('2000');
    await element(by.id('goal-proteinG')).replaceText('150');
    await element(by.id('save-goals')).tap();
    await visible(element(by.id('goals-card-calories')));
    await expect(element(by.id('goals-card-calories'))).toHaveText('2000 kcal a day');
    await element(by.label('Back')).tap();

    await element(by.id('tab-food')).tap();
    await visible(element(by.id('food-calorie-left')));
    await expect(element(by.id('food-calorie-left'))).toHaveText('2000 left');
    await element(by.id('add-food-breakfast')).tap();
    await element(by.id('food-search')).replaceText('bananas raw');
    await visible(element(by.label('Select Bananas, raw')));
    await element(by.label('Select Bananas, raw')).tap();
    await element(by.id('food-unit-grams')).tap();
    await element(by.id('food-quantity')).replaceText('225');
    await element(by.id('log-food')).tap();
    await visible(element(by.id('food-calorie-left')));
    await expect(element(by.id('food-calorie-left'))).toHaveText('1800 left');

    await device.terminateApp();
    await launch();
    await element(by.id('tab-food')).tap();
    await visible(element(by.id('food-calorie-left')));
    await expect(element(by.id('food-calorie-left'))).toHaveText('1800 left');
    await expect(element(by.id('food-total-protein-goal'))).toHaveText('of 150 g');
    // Yesterday had no goals, and setting them today does not change that.
    await element(by.id('food-prev-day')).tap();
    await expect(element(by.id('food-calorie-left'))).not.toExist();
  });

  it('adds a supplement once, counts it every day after restart, then changes and stops it', async () => {
    await element(by.id('tab-food')).tap();
    await waitFor(element(by.id('open-regimen'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(250, 'down');
    await element(by.id('open-regimen')).tap();
    await visible(element(by.id('regimen-empty')));
    await element(by.id('add-regimen')).tap();
    await visible(element(by.id('regimen-name')));
    await element(by.id('save-regimen')).tap();
    await visible(element(by.id('regimen-error')));
    await element(by.id('regimen-name')).replaceText('Zinc');
    await element(by.id('regimen-amount')).replaceText('15');
    await waitFor(element(by.id('regimen-use-dose'))).toBeVisible().whileElement(by.id('regimen-form')).scroll(250, 'down');
    await element(by.id('regimen-use-dose')).tap();
    await element(by.id('regimen-nutrients-toggle')).tap();
    await waitFor(element(by.id('regimen-calories'))).toBeVisible().whileElement(by.id('regimen-form')).scroll(150, 'down');
    await element(by.id('regimen-calories')).replaceText('10');
    await element(by.id('save-regimen')).tap();
    await visible(element(by.id('regimen-Zinc')));

    await device.terminateApp();
    await launch();
    await expect(element(by.id('today-calories'))).toHaveText('10');
    await element(by.id('tab-food')).tap();
    await visible(element(by.id('food-micros-toggle')));
    await expect(element(by.id('food-total-calories'))).toHaveText('10 kcal');
    await element(by.id('food-micros-toggle')).tap();
    await visible(element(by.id('food-micros-zincMg')));
    await expect(element(by.id('food-micros-zincMg'))).toHaveText('15 mg');
    await element(by.id('food-micros-zincMg-row')).tap();
    await visible(element(by.id('food-micros-zincMg-source-supplements')));
    await element(by.id('food-micros-zincMg-row')).tap();
    await waitFor(element(by.id('food-supplement-Zinc'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(250, 'down');

    await waitFor(element(by.id('open-regimen'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(250, 'down');
    await element(by.id('open-regimen')).tap();
    await element(by.id('regimen-Zinc')).tap();
    await visible(element(by.id('regimen-amount')));
    await element(by.id('regimen-amount')).replaceText('30');
    await element(by.id('save-regimen')).tap();
    await visible(element(by.text('30 mg, every day')));
    await element(by.id('regimen-Zinc')).tap();
    await waitFor(element(by.id('stop-regimen'))).toBeVisible().whileElement(by.id('regimen-form')).scroll(250, 'down');
    await element(by.id('stop-regimen')).tap();
    await element(by.id('stop-regimen')).tap();
    await visible(element(by.id('regimen-empty')));
  });

  it('collapses and expands one meal at a time without changing the totals', async () => {
    const logBanana = async meal => {
      await waitFor(element(by.id(`add-food-${meal}`))).toBeVisible().whileElement(by.id('food-scroll')).scroll(120, 'down');
      await element(by.id(`add-food-${meal}`)).tap();
      await element(by.id('food-search')).replaceText('bananas raw');
      await visible(element(by.label('Select Bananas, raw')));
      await element(by.label('Select Bananas, raw')).tap();
      await visible(element(by.id('log-food')));
      await element(by.id('food-unit-grams')).tap();
      await element(by.id('food-quantity')).replaceText('225');
      await element(by.id('log-food')).tap();
      await visible(element(by.id('screen-food-title')));
    };
    const rows = async count => {
      const found = element(by.label('Delete Bananas, raw'));
      if (count === 0) return expect(found).not.toExist();
      // Detox ignores the index in existence checks, so count the matches. It lists `elements` only for several.
      const matches = await found.getAttributes(); const shown = matches.elements ? matches.elements.length : 1;
      if (shown !== count) throw new Error(`Expected ${count} logged foods to show, found ${shown}`);
    };
    await element(by.id('tab-food')).tap();
    await expect(element(by.id('meal-toggle-breakfast'))).not.toExist();
    await logBanana('breakfast');
    await logBanana('lunch');
    await rows(2);

    await waitFor(element(by.id('meal-toggle-breakfast'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(120, 'down');
    await element(by.id('meal-toggle-breakfast')).tap();
    await rows(1);
    await expect(element(by.label('Breakfast, 1 food, 200 calories'))).toExist();
    await expect(element(by.id('food-total-calories'))).toHaveText('401 kcal');
    await waitFor(element(by.id('meal-toggle-lunch'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(120, 'down');
    await element(by.id('meal-toggle-lunch')).tap();
    await rows(0);
    await element(by.id('meal-toggle-breakfast')).tap();
    await rows(1);
  });

  it('creates a custom food, validates input, logs it, and finds it under My foods after restart', async () => {
    await element(by.id('tab-food')).tap();
    await element(by.id('add-food')).tap();
    await element(by.id('create-custom-food')).tap();
    await element(by.id('save-custom-food')).tap();
    await visible(element(by.id('custom-food-error')));
    await element(by.id('custom-food-name')).replaceText('Protein shake');
    await waitFor(element(by.id('custom-food-calories'))).toBeVisible().whileElement(by.id('custom-food-form')).scroll(60, 'down');
    await element(by.id('custom-food-calories')).replaceText('160');
    await element(by.id('custom-food-form')).scrollTo('bottom', 0.5, 0.3);
    await element(by.id('custom-food-protein')).replaceText('30');
    await element(by.id('custom-food-carbs')).replaceText('4');
    await element(by.id('custom-food-fat')).replaceText('3');
    await waitFor(element(by.id('custom-food-micros-toggle'))).toBeVisible().whileElement(by.id('custom-food-form')).scroll(120, 'down');
    await element(by.id('custom-food-micros-toggle')).tap();
    await waitFor(element(by.id('custom-food-fiberG'))).toBeVisible().whileElement(by.id('custom-food-form')).scroll(120, 'down');
    await element(by.id('custom-food-fiberG')).replaceText('7');
    await element(by.id('save-custom-food')).tap();
    await visible(element(by.id('log-food')));
    await expect(element(by.id('log-food-name'))).toHaveText('Protein shake');
    await element(by.id('food-meal-snack')).tap();
    await element(by.id('log-food')).tap();
    await visible(element(by.id('screen-food-title')));
    await expect(element(by.id('food-total-calories'))).toHaveText('160 kcal');
    await expect(element(by.id('food-total-protein'))).toHaveText('30 g');

    await device.terminateApp();
    await launch();
    await element(by.id('tab-food')).tap();
    await expect(element(by.id('food-total-calories'))).toHaveText('160 kcal');
    await element(by.id('food-micros-toggle')).tap();
    await waitFor(element(by.id('food-micros-fiberG'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(120, 'down');
    await expect(element(by.id('food-micros-fiberG'))).toHaveText('7 g');
    await expect(element(by.id('food-micros-ironMg'))).not.toExist();
    await element(by.id('food-micros-fiberG-row')).tap();
    await waitFor(element(by.id('food-micros-fiberG-source-0'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(120, 'down');
    await expect(element(by.label('Protein shake, 7 g, 100% of the total'))).toExist();
    await element(by.id('food-micros-fiberG-row')).tap();
    await expect(element(by.id('food-micros-fiberG-sources'))).not.toExist();
    await waitFor(element(by.id('food-micros-toggle'))).toBeVisible().whileElement(by.id('food-scroll')).scroll(120, 'up');
    await element(by.id('food-micros-toggle')).tap();
    await element(by.id('add-food')).tap();
    await element(by.id('food-scope-custom')).tap();
    await visible(element(by.label('Select Protein shake')));
    await element(by.label('Select Protein shake')).tap();
    await waitFor(element(by.id('delete-custom-food'))).toBeVisible().whileElement(by.id('log-food-scroll')).scroll(120, 'down');
  });

  it('finds a brand online, logs it, and keeps it on the phone after restart', async () => {
    await element(by.id('tab-food')).tap();
    await element(by.id('add-food-snack')).tap();
    await visible(element(by.id('create-custom-food')));
    await element(by.id('food-search')).replaceText('trailhouse');
    await visible(element(by.id('search-brands')));
    await element(by.id('search-brands')).tap();
    await visible(element(by.label('Select Test Oat Bar, Honey')));
    await element(by.label('Select Test Oat Bar, Honey')).tap();
    await visible(element(by.id('log-food')));
    await expect(element(by.id('log-food-brand'))).toHaveText('Trailhouse');
    await element(by.id('food-quantity')).replaceText('2');
    await expect(element(by.id('log-food-calories'))).toHaveText('360 kcal');
    await element(by.id('log-food')).tap();
    await visible(element(by.id('screen-food-title')));
    await expect(element(by.id('food-total-calories'))).toHaveText('360 kcal');

    await device.terminateApp();
    await launch();
    await element(by.id('tab-food')).tap();
    await expect(element(by.id('food-total-calories'))).toHaveText('360 kcal');
    // "All foods" only searches the phone, so finding it here proves it was saved.
    await element(by.id('add-food')).tap();
    await element(by.id('food-search')).replaceText('trailhouse');
    await visible(element(by.label('Select Test Oat Bar, Honey')));
    await expect(element(by.label('Select Trailhouse Oat Drink'))).not.toExist();

    // A failed lookup says so and offers a retry.
    await element(by.id('food-scope-branded')).tap();
    await element(by.id('food-search')).replaceText('offline test');
    await visible(element(by.id('brand-search-error')));
    await visible(element(by.id('brand-search-retry')));
  });
});
