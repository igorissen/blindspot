/** The text of `element` as a reader sees it, for specs: its words, each run of white space one space. */
export function words(element: Element | null | undefined): string | undefined {
  return element?.textContent?.replace(/\s+/g, ' ').trim();
}
