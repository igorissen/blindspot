/** Nicknames as a sentence lists them, in British English. */
const NAME_LIST = new Intl.ListFormat('en-GB', { style: 'long', type: 'conjunction' });

/** Nicknames as a sentence lists them: "Léa", "Léa and Sam", "Léa, Sam and Noor". */
export function listNames(nicknames: string[]): string {
  return NAME_LIST.format(nicknames);
}
