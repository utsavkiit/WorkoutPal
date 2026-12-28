export type MoveKind = 'hold' | 'reps';
export type Point = readonly [number, number];
export type Limb = readonly Point[];
/** A drawing on a 200 by 200 square with the floor at y = 187. Limbs are lines through joints. */
export interface Pose {
  /** Wall or bench. */
  prop?: Limb[];
  /** The other end of the movement, for drills. */
  ghost?: Limb[];
  /** Limbs on the side away from the viewer. */
  far?: Limb[];
  legs?: Limb[];
  torso: Limb;
  arms?: Limb[];
  /** Where the move should be felt. */
  feel: Limb[];
  head: Point;
}
export interface MobilityMove { id: string; name: string; area: string; kind: MoveKind; eachSide: boolean; cue: string; pose: Pose }

/**
 * Every stretch and drill a plan can use. `public.mobility_moves` in Supabase holds
 * the same ids, so a plan cannot name a move the app has no picture for. Add a move
 * here and in a new migration together; never change or reuse an id.
 */
export const MOBILITY_MOVES: readonly MobilityMove[] = [
  { id: 'calf-stretch', name: 'Calf stretch', area: 'Ankles', kind: 'hold', eachSide: true, cue: 'Hands on the wall, back leg straight, heel down.',
    pose: { prop: [[[178, 20], [178, 184]]], far: [[[118, 66], [146, 76], [170, 64]], [[90, 112], [128, 136], [120, 178], [136, 178]]], legs: [[[90, 112], [62, 146], [32, 178], [48, 180]]], torso: [[116, 62], [90, 112]], arms: [[[116, 62], [144, 66], [170, 50]]], feel: [[[58, 150], [37, 173]]], head: [130, 33] } },
  { id: 'ankle-rocks', name: 'Ankle rocks', area: 'Ankles', kind: 'reps', eachSide: true, cue: 'Half kneeling, drive your front knee past your toes and back. Keep the heel down.',
    pose: { ghost: [[[92, 118], [134, 122], [134, 172]]], legs: [[[100, 118], [72, 178], [28, 179]], [[100, 118], [158, 130], [136, 178], [156, 178]]], torso: [[106, 60], [100, 118]], arms: [[[106, 62], [126, 92], [150, 120]]], feel: [[[150, 148], [138, 174]]], head: [110, 29] } },
  { id: 'standing-forward-fold', name: 'Standing forward fold', area: 'Hamstrings', kind: 'hold', eachSide: false, cue: 'Hinge at the hips and let your head hang. Bend your knees a little if you need to.',
    pose: { legs: [[[84, 82], [86, 130], [84, 178], [102, 179]]], torso: [[84, 80], [116, 116]], arms: [[[118, 118], [122, 146], [116, 172]]], feel: [[[85, 98], [86, 128]]], head: [134, 140] } },
  { id: 'seated-forward-fold', name: 'Seated forward fold', area: 'Hamstrings', kind: 'hold', eachSide: false, cue: 'Legs long, reach toward your toes with a long back.',
    pose: { legs: [[[52, 172], [108, 174], [166, 176], [170, 156]]], torso: [[54, 166], [96, 122]], arms: [[[98, 122], [130, 142], [162, 158]]], feel: [[[68, 173], [104, 174]]], head: [120, 104] } },
  { id: 'half-kneeling-hamstring', name: 'Half-kneeling hamstring stretch', area: 'Hamstrings', kind: 'hold', eachSide: true, cue: 'Front leg straight, toes up. Push your hips back and lean forward.',
    pose: { far: [[[66, 120], [72, 178], [32, 179]]], legs: [[[66, 120], [112, 150], [156, 176], [166, 158]]], torso: [[106, 80], [68, 118]], arms: [[[106, 82], [116, 112], [116, 142]]], feel: [[[78, 128], [110, 149]]], head: [130, 60] } },
  { id: 'downward-dog', name: 'Downward dog', area: 'Hamstrings', kind: 'hold', eachSide: false, cue: 'Hips high, press your chest back and your heels toward the floor.',
    pose: { legs: [[[98, 66], [70, 122], [42, 176], [58, 180]]], torso: [[98, 68], [130, 118]], arms: [[[132, 120], [150, 150], [168, 178]]], feel: [[[90, 82], [70, 122]], [[62, 138], [48, 166]]], head: [122, 148] } },
  { id: 'hip-flexor-stretch', name: 'Hip flexor stretch', area: 'Hips', kind: 'hold', eachSide: true, cue: 'Half kneeling, squeeze the glute of your back leg and shift forward.',
    pose: { far: [[[92, 116], [140, 122], [140, 178], [158, 178]]], legs: [[[92, 116], [66, 178], [22, 179]]], torso: [[96, 58], [92, 116]], arms: [[[96, 60], [112, 88], [96, 108]]], feel: [[[90, 120], [72, 163]]], head: [99, 27] } },
  { id: 'couch-stretch', name: 'Couch stretch', area: 'Hips', kind: 'hold', eachSide: true, cue: 'Back shin up the wall, front foot flat. Stand tall through your chest.',
    pose: { prop: [[[22, 20], [22, 184]]], far: [[[86, 118], [136, 124], [136, 178], [154, 178]]], legs: [[[86, 118], [54, 176], [38, 118]]], torso: [[92, 60], [86, 118]], arms: [[[92, 62], [112, 88], [128, 114]]], feel: [[[83, 124], [60, 166]]], head: [96, 29] } },
  { id: 'standing-quad-stretch', name: 'Standing quad stretch', area: 'Hips', kind: 'hold', eachSide: true, cue: 'Hold your foot behind you, knees together, hips tucked under.',
    pose: { prop: [[[164, 20], [164, 184]]], far: [[[104, 54], [134, 66], [156, 58]], [[102, 108], [104, 144], [102, 178], [118, 179]]], legs: [[[102, 108], [100, 146], [60, 130]]], torso: [[104, 50], [102, 108]], arms: [[[102, 54], [78, 88], [62, 124]]], feel: [[[102, 114], [101, 142]]], head: [108, 20] } },
  { id: 'deep-squat-hold', name: 'Deep squat hold', area: 'Hips', kind: 'hold', eachSide: false, cue: 'Heels down, chest up. Press your knees out with your elbows.',
    pose: { far: [[[106, 80], [142, 98], [160, 88]]], legs: [[[66, 140], [122, 118], [104, 178], [124, 179]]], torso: [[106, 78], [66, 138]], arms: [[[106, 80], [136, 106], [158, 96]]], feel: [[[74, 137], [114, 121]]], head: [122, 50] } },
  { id: 'figure-four-stretch', name: 'Figure four stretch', area: 'Hips', kind: 'hold', eachSide: true, cue: 'On your back, ankle over the other knee. Pull that thigh toward you.',
    pose: { far: [[[118, 170], [120, 108], [166, 114]]], legs: [[[118, 170], [146, 132], [118, 112]]], torso: [[54, 174], [116, 174]], arms: [[[60, 168], [92, 144], [116, 132]]], feel: [[[120, 167], [142, 137]]], head: [26, 168] } },
  { id: 'butterfly-stretch', name: 'Butterfly stretch', area: 'Hips', kind: 'hold', eachSide: false, cue: 'Soles together, sit tall and let your knees drop.',
    pose: { legs: [[[92, 158], [42, 164], [94, 179]], [[108, 158], [158, 164], [106, 179]]], torso: [[100, 98], [100, 156]], arms: [[[90, 98], [74, 134], [94, 172]], [[110, 98], [126, 134], [106, 172]]], feel: [[[84, 160], [52, 163]], [[116, 160], [148, 163]]], head: [100, 62] } },
  { id: 'leg-swings', name: 'Leg swings', area: 'Hips', kind: 'reps', eachSide: true, cue: 'Hold the wall and swing one leg forward and back. Stay tall.',
    pose: { prop: [[[178, 20], [178, 184]]], ghost: [[[96, 106], [70, 138], [38, 158]]], far: [[[96, 106], [96, 144], [94, 178], [110, 179]]], legs: [[[96, 106], [126, 134], [148, 164]]], torso: [[98, 50], [96, 106]], arms: [[[98, 54], [136, 66], [170, 56]]], feel: [[[99, 110], [124, 132]]], head: [101, 20] } },
  { id: 'glute-bridge', name: 'Glute bridge', area: 'Hips', kind: 'reps', eachSide: false, cue: 'Press through your heels, lift your hips and squeeze. Lower slowly.',
    pose: { ghost: [[[62, 174], [112, 174]]], legs: [[[110, 136], [154, 122], [154, 178], [172, 179]]], torso: [[56, 170], [108, 138]], arms: [[[60, 176], [106, 179]]], feel: [[[100, 144], [122, 133]]], head: [28, 170] } },
  { id: 'childs-pose', name: 'Child\'s pose', area: 'Back', kind: 'hold', eachSide: false, cue: 'Sit back on your heels, reach long and breathe into your back.',
    pose: { legs: [[[58, 142], [104, 174], [38, 179]]], torso: [[60, 140], [116, 154]], arms: [[[118, 158], [152, 172], [186, 179]]], feel: [[[70, 141], [108, 151]]], head: [140, 152] } },
  { id: 'cobra-stretch', name: 'Cobra stretch', area: 'Back', kind: 'hold', eachSide: false, cue: 'Hips on the floor, press your chest up gently and look ahead.',
    pose: { legs: [[[94, 172], [54, 177], [16, 179]]], torso: [[94, 170], [118, 146], [130, 110]], arms: [[[130, 112], [142, 146], [140, 178]]], feel: [[[102, 164], [117, 147]]], head: [140, 78] } },
  { id: 'standing-side-bend', name: 'Standing side bend', area: 'Back', kind: 'hold', eachSide: true, cue: 'Reach up and over. Keep both feet flat and your hips level.',
    pose: { legs: [[[92, 116], [84, 178]], [[106, 116], [114, 178]]], torso: [[99, 112], [103, 88], [114, 66]], arms: [[[108, 62], [126, 30], [158, 22]], [[122, 72], [134, 98], [114, 114]]], feel: [[[89, 108], [93, 84], [104, 62]]], head: [138, 54] } },
  { id: 'cat-cow', name: 'Cat-cow', area: 'Back', kind: 'reps', eachSide: false, cue: 'On hands and knees, round your back up, then let it sink. Move with your breath.',
    pose: { ghost: [[[60, 112], [98, 134], [138, 110]]], legs: [[[56, 116], [58, 178], [22, 179]]], torso: [[58, 112], [78, 92], [102, 86], [126, 94], [140, 112]], arms: [[[140, 114], [142, 146], [142, 178]]], feel: [[[80, 91], [102, 86], [123, 93]]], head: [160, 134] } },
  { id: 'upper-back-rotation', name: 'Upper back rotation', area: 'Back', kind: 'reps', eachSide: true, cue: 'On hands and knees, reach one arm to the ceiling and follow it with your eyes.',
    pose: { ghost: [[[136, 108], [116, 142], [92, 164]]], far: [[[136, 112], [138, 146], [138, 178]]], legs: [[[56, 116], [58, 178], [22, 179]]], torso: [[58, 112], [136, 106]], arms: [[[134, 104], [138, 64], [144, 26]]], feel: [[[94, 109], [128, 107]]], head: [164, 100] } },
  { id: 'chest-stretch', name: 'Wall chest stretch', area: 'Shoulders', kind: 'hold', eachSide: true, cue: 'Hand on the wall behind you at shoulder height. Turn your chest away.',
    pose: { prop: [[[24, 20], [24, 184]]], far: [[[108, 110], [130, 142], [132, 178], [150, 179]]], legs: [[[108, 110], [96, 144], [86, 178], [102, 179]]], torso: [[112, 54], [108, 110]], arms: [[[110, 58], [72, 62], [34, 58]]], feel: [[[111, 62], [110, 84]]], head: [118, 24] } },
  { id: 'lat-stretch', name: 'Wall lat stretch', area: 'Shoulders', kind: 'hold', eachSide: false, cue: 'Hands on the wall, hips back. Let your chest sink between your arms.',
    pose: { prop: [[[180, 20], [180, 184]]], legs: [[[56, 100], [60, 140], [54, 178], [70, 179]]], torso: [[58, 98], [112, 106]], arms: [[[114, 104], [142, 92], [172, 80]]], feel: [[[84, 101], [116, 103]]], head: [134, 122] } },
  { id: 'arm-circles', name: 'Arm circles', area: 'Shoulders', kind: 'reps', eachSide: false, cue: 'Big slow circles, arms long. Go backward for half of them.',
    pose: { ghost: [[[100, 62], [62, 36], [34, 14]], [[100, 62], [138, 36], [166, 14]]], legs: [[[93, 118], [84, 178]], [[107, 118], [116, 178]]], torso: [[100, 64], [100, 114]], arms: [[[96, 60], [58, 62], [22, 64]], [[104, 60], [142, 62], [178, 64]]], feel: [[[88, 61], [72, 62]], [[112, 61], [128, 62]]], head: [100, 28] } },
  { id: 'wall-slides', name: 'Wall slides', area: 'Shoulders', kind: 'reps', eachSide: false, cue: 'Forearms on the wall, slide them up and down without shrugging.',
    pose: { prop: [[[150, 14], [150, 184]]], ghost: [[[108, 64], [132, 94], [140, 60]]], legs: [[[102, 118], [104, 148], [98, 178], [116, 179]]], torso: [[106, 62], [102, 116]], arms: [[[108, 64], [136, 56], [140, 18]]], feel: [[[105, 68], [103, 90]]], head: [106, 32] } },
  { id: 'march-in-place', name: 'March in place', area: 'Whole body', kind: 'reps', eachSide: true, cue: 'Drive your knees to hip height and swing your arms. Speed up until you feel warm.',
    pose: { far: [[[100, 58], [122, 84], [140, 60]], [[98, 108], [98, 144], [96, 178], [112, 179]]], legs: [[[98, 108], [136, 104], [130, 146], [146, 150]]], torso: [[100, 54], [98, 106]], arms: [[[98, 58], [74, 82], [92, 102]]], feel: [[[104, 107], [130, 105]]], head: [103, 24] } },
  { id: 'bodyweight-squats', name: 'Bodyweight squats', area: 'Hips', kind: 'reps', eachSide: false, cue: 'Sit down between your hips, heels flat, then stand tall. Go a little deeper each rep.',
    pose: { ghost: [[[100, 44], [98, 104]]], legs: [[[64, 134], [118, 122], [102, 178], [122, 179]]], torso: [[104, 80], [66, 130]], arms: [[[104, 82], [134, 86], [164, 80]]], feel: [[[72, 132], [112, 123]]], head: [120, 52] } },
  { id: 'overhead-triceps-stretch', name: 'Overhead triceps stretch', area: 'Shoulders', kind: 'hold', eachSide: true, cue: 'Hand down your upper back. Use the other hand to ease your elbow back.',
    pose: { legs: [[[93, 124], [84, 178]], [[107, 124], [116, 178]]], torso: [[100, 82], [100, 120]], arms: [[[86, 80], [70, 40], [116, 22]], [[114, 80], [126, 24], [108, 66]]], feel: [[[116, 72], [124, 34]]], head: [98, 50] } },
  { id: 'cross-body-shoulder-stretch', name: 'Cross-body shoulder stretch', area: 'Shoulders', kind: 'hold', eachSide: true, cue: 'Bring one arm across your chest and hug it in with the other. Keep that shoulder down.',
    pose: { legs: [[[93, 118], [84, 178]], [[107, 118], [116, 178]]], torso: [[100, 66], [100, 114]], arms: [[[88, 62], [62, 100], [72, 72]], [[112, 64], [76, 78], [34, 78]]], feel: [[[114, 65], [82, 77]]], head: [100, 30] } },
];

const byId = new Map(MOBILITY_MOVES.map((move) => [move.id, move]));
export const findMove = (id: string): MobilityMove | undefined => byId.get(id);
