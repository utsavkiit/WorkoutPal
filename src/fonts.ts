import { useFonts } from 'expo-font';
import { FACES } from './typography';

/** Fonts ship inside the app, so this works offline. A failed load falls back to the system font. */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    [FACES.regular]: require('../assets/fonts/Archivo-Regular.ttf'),
    [FACES.medium]: require('../assets/fonts/Archivo-Medium.ttf'),
    [FACES.semibold]: require('../assets/fonts/Archivo-SemiBold.ttf'),
    [FACES.bold]: require('../assets/fonts/Archivo-Bold.ttf'),
    [FACES.display]: require('../assets/fonts/Archivo-Display.ttf'),
  });
  if (error) console.warn('[fonts] using the system font:', error);
  return loaded || !!error;
}
