import React from 'react';
import Animated, { interpolateColor, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { BODY, BodyRegion, BodySide } from '../../muscles/assets/bodyModel';
import { RegionModel } from '../../muscles/model';
import { MuscleId } from '../../muscles/types';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** One muscle: all of its paths share a single animated fill so mode/period changes cross-fade smoothly. */
function Region({ side, region, color, selected, dimmed, stroke, label, onPress }: { side: BodySide; region: BodyRegion; color: string; selected: boolean; dimmed: boolean; stroke: string; label: string; onPress: () => void }) {
  const reduce = useReducedMotion();
  const from = useSharedValue(color), to = useSharedValue(color), progress = useSharedValue(1);
  const last = React.useRef(color);
  React.useEffect(() => {
    if (last.current === color) return;
    from.value = last.current; to.value = color; progress.value = 0; last.current = color;
    progress.value = reduce ? 1 : withTiming(1, { duration: 280 });
  }, [color, reduce]);
  const animatedProps = useAnimatedProps(() => ({ fill: interpolateColor(progress.value, [0, 1], [from.value, to.value]) }));
  return (
    <G opacity={dimmed ? 0.4 : 1} onPress={onPress} accessible accessibilityRole="button" accessibilityLabel={label}>
      {region.paths.map((p, i) => {
        const id = `${side}-${region.muscle}-${i}`;
        return (
          <React.Fragment key={id}>
            {p.clip ? <Defs><ClipPath id={id}><Rect x={p.clip.x} y={p.clip.y} width={p.clip.width} height={p.clip.height} /></ClipPath></Defs> : null}
            <AnimatedPath d={p.d} animatedProps={animatedProps} stroke={selected ? '#FFFFFF' : stroke} strokeWidth={selected ? 7 : 3} strokeLinejoin="round" clipPath={p.clip ? `url(#${id})` : undefined} />
          </React.Fragment>
        );
      })}
    </G>
  );
}

export function BodyFigure({ side, regions, selected, height, silhouette, stroke, selectedStroke, onSelect }: {
  side: BodySide; regions: Record<MuscleId, RegionModel>; selected: MuscleId | null; height: number; silhouette: string; stroke: string; selectedStroke?: string; onSelect: (m: MuscleId) => void;
}) {
  const geo = BODY[side];
  // Draw the selected muscle last so its outline is not covered by neighbours.
  const ordered = [...geo.regions].sort((a, b) => Number(a.muscle === selected) - Number(b.muscle === selected));
  return (
    <Svg viewBox={geo.viewBox} width={height / 2} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {geo.silhouette.map((d, i) => <Path key={i} d={d} fill={silhouette} />)}
      {ordered.map(r => <Region key={r.muscle} side={side} region={r} color={regions[r.muscle].color} selected={r.muscle === selected} dimmed={selected !== null && r.muscle !== selected} stroke={stroke} label={regions[r.muscle].accessibilityLabel} onPress={() => onSelect(r.muscle)} />)}
    </Svg>
  );
}
