/** The three displays Blindspot serves, by the path each one is opened at. */
export const DISPLAYS = ['host', 'board', 'play'] as const;

export type Display = (typeof DISPLAYS)[number];
