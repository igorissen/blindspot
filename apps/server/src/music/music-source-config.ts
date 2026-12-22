/** The music sources Blindspot can run with. */
export const MUSIC_SOURCE_KINDS = ['fake', 'spotify'] as const;

export type MusicSourceKind = (typeof MUSIC_SOURCE_KINDS)[number];

/** What the Spotify sign-in needs: the Host's own app, and no client secret (#10). */
export interface SpotifyConfig {
  clientId: string;
  /** Must match a redirect URI registered on the Host's Spotify app exactly. */
  redirectUri: string;
}

/** Where the music comes from, and what that source needs to run. */
export type MusicSourceConfig = { kind: 'fake' } | ({ kind: 'spotify' } & SpotifyConfig);

/** Reads `MUSIC_SOURCE` and, for Spotify, its `.env` values, and refuses to start without what it needs. */
export function musicSourceConfigFrom(env: NodeJS.ProcessEnv): MusicSourceConfig {
  const kind = env['MUSIC_SOURCE'];
  switch (kind) {
    case 'fake':
      return { kind };
    case 'spotify':
      return { kind, ...spotifyConfigFrom(env) };
    case undefined:
    case '':
      throw new Error('Set MUSIC_SOURCE to spotify or fake to run Blindspot.');
    default:
      throw new Error(
        `Unknown MUSIC_SOURCE "${kind}": use one of ${MUSIC_SOURCE_KINDS.join(', ')}.`,
      );
  }
}

function spotifyConfigFrom(env: NodeJS.ProcessEnv): SpotifyConfig {
  const clientId = required(env, 'SPOTIFY_CLIENT_ID');
  const redirectUri = required(env, 'SPOTIFY_REDIRECT_URI');
  if (URL.parse(redirectUri)?.pathname !== '/callback') {
    throw new Error(
      'SPOTIFY_REDIRECT_URI must end in /callback, like http://127.0.0.1:8888/callback.',
    );
  }
  return { clientId, redirectUri };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (value) return value;
  throw new Error(`Set ${name} in .env to run Blindspot with Spotify: see .env.example.`);
}
