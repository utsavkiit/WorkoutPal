import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { FACES, display, faceForWeight } from './typography';

test('maps every weight the app uses to a bundled face', () => {
  assert.equal(faceForWeight(undefined), FACES.regular);
  assert.equal(faceForWeight('normal'), FACES.regular);
  assert.equal(faceForWeight('400'), FACES.regular);
  assert.equal(faceForWeight('500'), FACES.medium);
  assert.equal(faceForWeight('600'), FACES.semibold);
  assert.equal(faceForWeight('bold'), FACES.bold);
  for (const weight of ['700', '800', '900', 900]) assert.equal(faceForWeight(weight), FACES.bold);
});

test('every face has a font file', () => {
  for (const face of Object.values(FACES)) assert.ok(existsSync(new URL(`../assets/fonts/${face}.ttf`, import.meta.url)), face);
});

test('display figures use the display face with fixed-width digits', () => {
  assert.equal(display(32).fontFamily, FACES.display);
  assert.deepEqual(display(32).fontVariant, ['tabular-nums']);
});

test('screens import the themed Text, never the React Native one', () => {
  const root = new URL('..', import.meta.url).pathname;
  const files = ['app', 'src'].flatMap((dir) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).map((file) => join(dir, file)));
  const offenders = files.filter((file) => file.endsWith('.tsx') && !file.endsWith('components/Text.tsx')).filter((file) => {
    const names = readFileSync(join(root, file), 'utf8').match(/import \{([^}]*)\} from ["']react-native["']/)?.[1] ?? '';
    return names.split(',').some((name) => ['Text', 'TextInput'].includes(name.trim()));
  });
  assert.deepEqual(offenders, []);
});
