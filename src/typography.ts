// Archivo is bundled as separate files, one per weight. React Native cannot pick
// a file from `fontWeight` alone, so shared text components map weight -> face.
export const FACES = {
  regular: 'Archivo-Regular',
  medium: 'Archivo-Medium',
  semibold: 'Archivo-SemiBold',
  bold: 'Archivo-Bold',
  /** Wide, heavy cut for screen titles and headline figures. */
  display: 'Archivo-Display',
} as const;

export function faceForWeight(weight: string | number | null | undefined): string {
  const value = weight === 'bold' ? 700 : Number(weight ?? 400);
  if (!Number.isFinite(value) || value < 450) return FACES.regular;
  if (value < 575) return FACES.medium;
  if (value < 675) return FACES.semibold;
  return FACES.bold;
}

/** Style for titles and headline figures. Digits share one width so totals do not jitter. */
export const display = (fontSize: number) => ({
  fontFamily: FACES.display,
  fontSize,
  letterSpacing: -0.02 * fontSize,
  fontVariant: ['tabular-nums' as const],
});
