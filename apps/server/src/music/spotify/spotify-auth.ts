import type { SignIn } from '@blindspot/shared';
import { Logger } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { stackOf } from '../../errors.js';
import type { SpotifyConfig } from '../music-source-config.js';
import { MusicStoppedError } from '../music-source.js';

/**
 * What Blindspot asks the Host to allow: playback in the Host Console and their Playlists (#10).
 * The Web Playback SDK refuses a token without `user-read-email` and `user-read-private`
 * ("Token does not satisfy scope."), even though Blindspot reads neither.
 */
export const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-email',
  'user-read-private',
] as const;

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
/** An access token this close to expiring is refreshed before use, so a call never starts with a stale one. */
const REFRESH_MARGIN_MS = 60_000;
/**
 * How long a refresh waits for Spotify before the music stops: well within the Session's playback
 * timeout (5 s), even after a play's wait for the Host Console's device (3 s), so a hanging refresh
 * stops the music before the track it was for is skipped as unplayable.
 */
const REFRESH_TIMEOUT_MS = 1_500;
/** Sign-ins started but not yet back from Spotify. The oldest is dropped past this. */
const MAX_PENDING_SIGN_INS = 5;

/** The `fetch` the sign-in calls Spotify with. Tests swap in recorded responses. */
export const SPOTIFY_FETCH = Symbol('SpotifyFetch');

/** What Spotify's redirect to `/callback` carries. */
export interface CallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

/**
 * Thrown when Spotify is needed but the Host is not signed in, or their sign-in has run out: the
 * music stops until they sign in again.
 */
export class NotSignedInError extends MusicStoppedError {
  constructor(message = 'Sign in to Spotify to play the music.') {
    super(message);
  }
}

interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** Milliseconds since the Unix epoch. */
  expiresAt: number;
}

/** Why a sign-in or refresh failed. Only `refused`, Spotify's 400, means the grant is spent for good. */
type FailureReason = 'denied' | 'expired' | 'refused' | 'unreachable' | 'malformed';

/** What the Host sees for each failure. */
const MESSAGES: Record<FailureReason | 'ranOut', string> = {
  denied: 'Blindspot can’t play without access to your Spotify account. Sign in and allow it.',
  expired: 'This sign-in has expired. Sign in again.',
  refused: 'Spotify refused the sign-in. Sign in again.',
  malformed: 'Spotify refused the sign-in. Sign in again.',
  unreachable: 'Blindspot couldn’t reach Spotify. Check the connection and sign in again.',
  ranOut: 'Your Spotify sign-in ran out. Sign in again.',
};

/** What the Host sees when a refresh can't reach Spotify: their sign-in still holds. */
const REFRESH_UNREACHABLE =
  'Blindspot couldn’t reach Spotify. Check the connection, then reconnect.';

/** A failed sign-in or refresh: the message is for the Host, `detail` for the log. */
class SignInFailure extends Error {
  constructor(
    readonly reason: FailureReason,
    readonly detail: string,
  ) {
    super(MESSAGES[reason]);
  }
}

/**
 * The Host's Spotify sign-in: Authorization Code with PKCE run by the server,
 * with the Client ID only and no client secret (#10). The tokens live in this
 * object and nowhere else, so the Host signs in again after each server start.
 */
export class SpotifyAuth {
  /** Code verifiers by the `state` their sign-in sent to Spotify. */
  private readonly pending = new Map<string, string>();
  private tokens: Tokens | null = null;
  private refreshing: Promise<Tokens> | null = null;
  private lastError: string | null = null;

  constructor(
    private readonly config: SpotifyConfig,
    private readonly fetch: typeof globalThis.fetch,
    private readonly now: () => number,
    private readonly logger: Pick<Logger, 'error'> = new Logger('Spotify'),
  ) {}

  signIn(): SignIn {
    return this.tokens ? { status: 'signedIn' } : { status: 'signedOut', error: this.lastError };
  }

  /** Starts a sign-in and returns the Spotify consent page to send the Host to. */
  beginSignIn(): string {
    const verifier = randomBytes(64).toString('base64url');
    const state = randomBytes(16).toString('base64url');
    this.pending.set(state, verifier);
    for (const oldest of this.pending.keys()) {
      if (this.pending.size <= MAX_PENDING_SIGN_INS) break;
      this.pending.delete(oldest);
    }
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      response_type: 'code',
      redirect_uri: this.config.redirectUri,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      state,
      scope: SPOTIFY_SCOPES.join(' '),
    }).toString();
    return url.href;
  }

  /** Finishes the sign-in Spotify redirected back from. A failure is logged and shown to the Host, never thrown. */
  async completeSignIn({ code, state, error }: CallbackQuery): Promise<void> {
    const verifier = state === undefined ? undefined : this.pending.get(state);
    if (state !== undefined) this.pending.delete(state);
    try {
      if (!verifier) throw new SignInFailure('expired', 'unknown or spent state');
      if (error) {
        throw new SignInFailure(error === 'access_denied' ? 'denied' : 'refused', error);
      }
      if (!code) throw new SignInFailure('refused', 'no code');
      this.tokens = await this.requestTokens(
        {
          grant_type: 'authorization_code',
          code,
          redirect_uri: this.config.redirectUri,
          code_verifier: verifier,
        },
        null,
      );
      this.lastError = null;
    } catch (failure) {
      this.lastError = failure instanceof SignInFailure ? failure.message : MESSAGES.refused;
      const detail = failure instanceof SignInFailure ? failure.detail : stackOf(failure);
      this.logger.error(`The Spotify sign-in failed: ${detail}`);
    }
  }

  /**
   * A valid access token for the Web API, refreshed first if it is about to
   * expire. Throws `NotSignedInError` if the Host is not signed in, or if
   * Spotify refuses the refresh, which signs the Host out; any other failed
   * refresh, such as one Spotify leaves unanswered, throws a `MusicStoppedError`
   * and keeps them signed in, to try again next time.
   */
  async accessToken(): Promise<string> {
    const tokens = this.tokens;
    if (!tokens) throw new NotSignedInError();
    if (tokens.expiresAt - REFRESH_MARGIN_MS > this.now()) return tokens.accessToken;
    this.refreshing ??= this.refresh(tokens).finally(() => (this.refreshing = null));
    return (await this.refreshing).accessToken;
  }

  private async refresh(tokens: Tokens): Promise<Tokens> {
    try {
      // A refresh that answers after the timeout is still kept, since Spotify may have rotated
      // the refresh token; a new sign-in while it was out wins over it.
      const request = this.requestTokens(
        { grant_type: 'refresh_token', refresh_token: tokens.refreshToken },
        tokens.refreshToken,
      ).then((refreshed) => {
        if (this.tokens === tokens) this.tokens = refreshed;
        return refreshed;
      });
      return await withTimeout(
        request,
        REFRESH_TIMEOUT_MS,
        () => new SignInFailure('unreachable', `no answer within ${REFRESH_TIMEOUT_MS} ms`),
      );
    } catch (failure) {
      if (!(failure instanceof SignInFailure) || failure.reason !== 'refused') {
        const detail = failure instanceof SignInFailure ? failure.detail : stackOf(failure);
        this.logger.error(`The Spotify sign-in could not be refreshed: ${detail}`);
        throw new MusicStoppedError(REFRESH_UNREACHABLE);
      }
      this.logger.error(`Spotify refused to refresh the sign-in: ${failure.detail}`);
      if (this.tokens === tokens) {
        this.tokens = null;
        this.lastError = MESSAGES.ranOut;
      }
      throw new NotSignedInError(MESSAGES.ranOut);
    }
  }

  /** Calls Spotify's token endpoint. `currentRefreshToken` is kept when Spotify does not rotate it. */
  private async requestTokens(
    grant: Record<string, string>,
    currentRefreshToken: string | null,
  ): Promise<Tokens> {
    const requestedAt = this.now();
    let response: Response;
    try {
      response = await this.fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ ...grant, client_id: this.config.clientId }).toString(),
      });
    } catch (failure) {
      throw new SignInFailure('unreachable', stackOf(failure));
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const code =
        isRecord(body) && typeof body['error'] === 'string' ? body['error'] : 'no error code';
      const detail = `${response.status} ${code}`;
      throw new SignInFailure(response.status === 400 ? 'refused' : 'unreachable', detail);
    }
    return tokensFrom(body, currentRefreshToken, requestedAt);
  }
}

/** `work`, or the error `timedOut` makes if it hasn't settled within `ms`. */
function withTimeout<T>(work: Promise<T>, ms: number, timedOut: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timedOut()), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

function tokensFrom(
  body: unknown,
  currentRefreshToken: string | null,
  requestedAt: number,
): Tokens {
  if (isRecord(body)) {
    const { access_token, refresh_token, expires_in } = body;
    const refreshToken = typeof refresh_token === 'string' ? refresh_token : currentRefreshToken;
    if (typeof access_token === 'string' && typeof expires_in === 'number' && refreshToken) {
      return {
        accessToken: access_token,
        refreshToken,
        expiresAt: requestedAt + expires_in * 1000,
      };
    }
  }
  throw new SignInFailure('malformed', 'Spotify answered without the expected tokens');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
