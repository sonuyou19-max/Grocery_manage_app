/**
 * The camera and photo questions an iPhone asks, in the app's languages.
 *
 * Expo's own `locales` setting writes for both systems, and what it writes for
 * Android stops the Android release build. This calls only the iPhone half, so
 * the Android project comes out exactly as it does without it. See
 * locales/README.md.
 */
const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

module.exports = (config, { locales }) =>
  withXcodeProject(config, async (c) => {
    c.modResults = await IOSConfig.Locales.setLocalesAsync(
      { ...c, locales },
      { projectRoot: c.modRequest.projectRoot, project: c.modResults },
    );
    return c;
  });
