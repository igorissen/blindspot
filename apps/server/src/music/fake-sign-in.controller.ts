import { Controller, Get, Redirect } from '@nestjs/common';

/**
 * The fake music source needs no sign-in, so its *Sign in again* goes straight back to the Host
 * Console, which then reconnects the music, as it does back from Spotify.
 */
@Controller()
export class FakeSignInController {
  @Get('login')
  @Redirect('/host')
  login(): void {}
}
