# What an iPhone says when Korb asks for the camera or the photos

One file per language. `plugins/ios-permission-texts.js` puts them into the
iPhone project when the app is built. The English text is also the default in
`app.json` (the `expo-camera` and `expo-image-picker` plugins), and
`scripts/check-native-config.mjs` keeps the two the same.

They only show in an installed app. Expo Go asks with its own words.

Android shows no text of ours when it asks, so there is nothing to translate.

## Not through `locales` in `app.json`

That setting writes for both systems. For Android it once created string files
that did not match the default ones, and the release build stopped at the lint
checks `ExtraTranslation` and `MissingTranslation`. The plugin calls only the
iPhone half, so the Android project is the same with and without it.

To check after a change, in a copy of the project:
`npx expo prebuild --no-install`, then look at `ios/Korb/Supporting/*.lproj` and
make sure `android/app/src/main/res` holds no `values-b+*` folder.

## What the texts may say

What happens, in both uses: a store card is read on the phone and its picture
goes nowhere; a receipt photo is sent to be read. Apple refuses a text that
leaves out a use (guideline 5.1.1), and "never uploaded" is not true of receipts.
