import { useColorScheme } from 'react-native';
// Colour is reserved for data: `train` marks training that is done, and
// protein/carbs/fat mark food. Controls and links use `accent`, which is ink.
const light={background:'#EEF0F3',surface:'#FFFFFF',elevated:'#E2E6EB',text:'#14171C',secondary:'#59606B',border:'#D8DCE3',accent:'#14171C',onAccent:'#FFFFFF',train:'#2356D8',onTrain:'#FFFFFF',protein:'#D93A2B',carbs:'#E5A700',fat:'#12734A',idle:'#C9CFD9',shaft:'#98A0AC',danger:'#B3261E',input:'#E2E6EB',tab:'#FFFFFF',shadow:'#000000'};
const dark={background:'#0E1014',surface:'#1B1E24',elevated:'#2C313A',text:'#F2F4F7',secondary:'#A3ABB8',border:'#343A45',accent:'#F2F4F7',onAccent:'#14171C',train:'#4F7DF0',onTrain:'#0B0D11',protein:'#D93A2B',carbs:'#C48F00',fat:'#1F8F5F',idle:'#414956',shaft:'#6B7482',danger:'#FF8A7D',input:'#2C313A',tab:'#1B1E24',shadow:'#000000'};
export type Theme=typeof light;
export const themes={light,dark};
export const useTheme=():Theme=>useColorScheme()==='dark'?dark:light;
