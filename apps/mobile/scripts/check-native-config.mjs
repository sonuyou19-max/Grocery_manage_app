/**
 * What the installed app asks of a phone, and how it explains it.
 *
 * None of this can be seen in Expo Go, which asks with its own words, so a
 * mistake here is found by the person who reviews the app for the store.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (...p) => JSON.parse(readFileSync(join(APP, ...p), 'utf8'));
let failures = 0;
const check = (name, ok, detail = '') => {
  if (ok) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`);
};

const { expo } = json('app.json');
const plugin = (name) => expo.plugins.find((p) => Array.isArray(p) && p[0] === name)?.[1] ?? {};
const camera = plugin('expo-camera');
const photos = plugin('expo-image-picker');
const texts = plugin('./plugins/ios-permission-texts').locales ?? {};

const LANGUAGES = ['de', 'en', 'es', 'fr', 'it', 'nl', 'pl'];
check('every language of the app has its texts', Object.keys(texts).sort().join() === LANGUAGES.join(), Object.keys(texts).join());
// English too: without a file of its own an English phone may be given another
// language from this list.
const en = json('locales', 'en.json');
check('the English texts are the default ones',
  en.NSCameraUsageDescription === camera.cameraPermission && en.NSPhotoLibraryUsageDescription === photos.photosPermission);

const CARD = { de: 'Kundenkarte', en: 'store card', es: 'tarjeta', fr: 'carte', it: 'carta', nl: 'klantenkaart', pl: 'karty|kartę' };
const RECEIPT = { de: 'Bon', en: 'receipt', es: 'ticket', fr: 'ticket', it: 'scontrino', nl: 'bon', pl: 'paragon' };
const SENT = { de: 'gesendet', en: 'is sent', es: 'se envía', fr: 'envoyée', it: 'inviata', nl: 'verstuurd', pl: 'wysyłane' };
for (const l of LANGUAGES) {
  const file = texts[l] ? json(texts[l]) : {};
  const both = [file.NSCameraUsageDescription ?? '', file.NSPhotoLibraryUsageDescription ?? ''];
  check(`${l}: both texts name the card, the receipt, and that a receipt is sent`,
    both.every((t) => [CARD, RECEIPT, SENT].every((w) => new RegExp(w[l]).test(t))));
  check(`${l}: nothing else is in the file`, Object.keys(file).length === 2);
}

check('Expo’s own `locales` stays unused, which broke the Android build', expo.locales === undefined);
check('the plugin is there and loads', existsSync(join(APP, 'plugins', 'ios-permission-texts.js')) &&
  typeof createRequire(import.meta.url)('../plugins/ios-permission-texts.js') === 'function');

check('no microphone on an iPhone', camera.microphonePermission === false && photos.microphonePermission === false);
const blocked = expo.android.blockedPermissions ?? [];
check('no microphone and no drawing over other apps on Android',
  ['RECORD_AUDIO', 'SYSTEM_ALERT_WINDOW'].every((p) => blocked.includes(`android.permission.${p}`)));

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
