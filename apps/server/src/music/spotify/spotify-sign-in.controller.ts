import { Controller, Get, Inject, Query, Redirect } from '@nestjs/common';
import { type CallbackQuery, SpotifyAuth } from './spotify-auth.js';

/** The Host Console's Spotify sign-in: `/login` sends the Host to Spotify, which sends them back to `/callback`. */
@Controller()
export class SpotifySignInController {
  constructor(@Inject(SpotifyAuth) private readonly auth: SpotifyAuth) {}

  @Get('login')
  @Redirect()
  login(): { url: string } {
    return { url: this.auth.beginSignIn() };
  }

  /** Back to the Host Console either way: its snapshot shows whether the sign-in worked. */
  @Get('callback')
  @Redirect('/host')
  async callback(@Query() query: Record<string, unknown>): Promise<void> {
    await this.auth.completeSignIn({
      code: text(query['code']),
      state: text(query['state']),
      error: text(query['error']),
    } satisfies CallbackQuery);
  }
}

/** A query parameter given once, or `undefined`: a repeated one comes as an array and is ignored. */
function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
