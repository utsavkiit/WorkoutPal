import React from 'react';
import { View } from 'react-native';
import { Limb, findMove } from '../mobility/catalog';
import { useTheme } from '../theme';

/** Drawn from the move's joints, so it stays sharp at any size, follows light and dark, and works offline. */
export function MovePicture({ moveId, size }: { moveId: string; size: number }) {
  const t = useTheme(); const move = findMove(moveId);
  if (!move) return null;
  const { pose } = move; const scale = size / 200;
  const limb = (points: Limb, color: string, width: number, key: string) => points.slice(1).map(([x2, y2], index) => {
    const [x1, y1] = points[index]; const length = Math.hypot(x2 - x1, y2 - y1) + width;
    return <View key={`${key}-${index}`} style={{ position: 'absolute', left: ((x1 + x2 - length) / 2) * scale, top: ((y1 + y2 - width) / 2) * scale, width: length * scale, height: width * scale, borderRadius: (width * scale) / 2, backgroundColor: color, transform: [{ rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` }] }} />;
  });
  const limbs = (list: Limb[] | undefined, color: string, width: number, key: string) => (list ?? []).map((points, index) => limb(points, color, width, `${key}-${index}`));
  return <View accessible accessibilityRole="image" accessibilityLabel={`Picture of ${move.name}`} style={{ width: size, height: size }}>
    {limb([[10, 187], [190, 187]], t.idle, 4, 'floor')}
    {limbs(pose.prop, t.idle, 6, 'prop')}
    {limbs(pose.ghost, t.idle, 11, 'ghost')}
    {limbs(pose.far, t.shaft, 13, 'far')}
    {limbs(pose.legs, t.text, 15, 'leg')}
    {limb(pose.torso, t.text, 24, 'torso')}
    {limbs(pose.arms, t.text, 11, 'arm')}
    {limbs(pose.feel, t.train, 13, 'feel')}
    <View style={{ position: 'absolute', left: (pose.head[0] - 15) * scale, top: (pose.head[1] - 15) * scale, width: 30 * scale, height: 30 * scale, borderRadius: 15 * scale, backgroundColor: t.text }} />
  </View>;
}
