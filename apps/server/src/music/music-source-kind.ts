/** The music sources Blindspot can run with. Spotify joins this list with its adapter. */
export const MUSIC_SOURCE_KINDS = ['fake'] as const;

export type MusicSourceKind = (typeof MUSIC_SOURCE_KINDS)[number];

/** Reads `MUSIC_SOURCE` from the environment, and refuses to start without a music source it knows. */
export function musicSourceKindFrom(env: NodeJS.ProcessEnv): MusicSourceKind {
  const kind = env['MUSIC_SOURCE'];
  const known = MUSIC_SOURCE_KINDS.find((candidate) => candidate === kind);
  if (known) return known;
  throw new Error(
    kind === undefined
      ? 'Set MUSIC_SOURCE=fake to run Blindspot: Spotify is not supported yet.'
      : `Unknown MUSIC_SOURCE "${kind}": use one of ${MUSIC_SOURCE_KINDS.join(', ')}.`,
  );
}
