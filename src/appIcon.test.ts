import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const catalog = 'ios/WorkoutPal/Images.xcassets/AppIcon.appiconset';
const icons: Record<string, string> = JSON.parse(readFileSync('app.json', 'utf8')).expo.ios.icon;
const { images } = JSON.parse(readFileSync(`${catalog}/Contents.json`, 'utf8'));

for (const variant of ['light', 'dark', 'tinted']) {
  test(`the ${variant} app icon is an opaque 1024px PNG and the native project ships the same file`, () => {
    const png = readFileSync(icons[variant]);
    assert.equal(png.readUInt32BE(16), 1024);
    assert.equal(png.readUInt32BE(20), 1024);
    assert.equal(png[25], 2, 'colour type must be RGB without alpha');
    const entry = images.find((image: { appearances?: { value: string }[] }) => (image.appearances?.[0].value ?? 'light') === variant);
    assert.ok(png.equals(readFileSync(`${catalog}/${entry.filename}`)));
  });
}
