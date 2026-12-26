/**
 * Whether a name says of itself that the thing is fresh, in the app's languages.
 *
 * "Fresh tomatoes" are never the tin, and "frischer Thymian" is never the jar,
 * whatever shelf or section they came with. "Freshly ground" is about the
 * grinding and does not count.
 */
const FRESH =
  /(?:^|\s)(?:fresh|frisch(?:e[rnms]?)?|frais|fra[iî]ches?|fresc[oai]s?|fresch[ie]|verse?|[sś]wie[zż](?:y|a|e|ego|ej|ych))(?=\s|$)/i;

export const saysFresh = (name: string): boolean => FRESH.test(name);
