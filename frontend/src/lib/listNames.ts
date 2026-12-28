/** "Bank, Taxes, Home": names in a sentence, as the language separates them. */
export const listNames = (names: readonly string[], language?: string): string =>
  new Intl.ListFormat(language, { style: "short", type: "unit" }).format(names);
