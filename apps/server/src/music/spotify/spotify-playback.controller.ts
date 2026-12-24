import {
  Body,
  BadRequestException,
  type CanActivate,
  Controller,
  type ExecutionContext,
  Get,
  Header,
  HttpCode,
  Inject,
  Injectable,
  Put,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import * as v from 'valibot';
import { isLoopback } from '../../session/loopback.js';
import { NotSignedInError, SpotifyAuth } from './spotify-auth.js';
import { SpotifyMusicSource } from './spotify-music-source.js';

/**
 * Lets through only requests from the laptop itself, where the Host Console runs (ADR 0002,
 * ADR 0003), to a page opened at a loopback address: a site whose domain was rebound to 127.0.0.1
 * connects from the laptop too, but names its own domain in `Host`.
 */
@Injectable()
class LoopbackOnly implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      socket: { remoteAddress?: string };
      headers: { host?: string };
    }>();
    return isLoopback(request.socket.remoteAddress ?? '') && namesLoopback(request.headers.host);
  }
}

/** Whether a `Host` header names a loopback address, such as `127.0.0.1:8888` or `[::1]:8888`. */
function namesLoopback(host: string | undefined): boolean {
  const hostname = host === undefined ? undefined : URL.parse(`http://${host}`)?.hostname;
  return hostname !== undefined && isLoopback(hostname.replace(/^\[(.*)\]$/, '$1'));
}

const DeviceSchema = v.object({ deviceId: v.pipe(v.string(), v.nonEmpty(), v.maxLength(200)) });

/**
 * What the Host Console's Web Playback SDK player needs from the server (ADR 0002): the Host's
 * access token, which it asks for whenever it connects, and where it reports the "Blindspot"
 * device it registered, which every Round then plays on. Only the laptop may call it, so no phone
 * on the LAN ever sees the token.
 */
@Controller('api/spotify')
@UseGuards(LoopbackOnly)
export class SpotifyPlaybackController {
  constructor(
    @Inject(SpotifyAuth) private readonly auth: SpotifyAuth,
    @Inject(SpotifyMusicSource) private readonly music: SpotifyMusicSource,
  ) {}

  @Get('token')
  @Header('cache-control', 'no-store')
  async token(): Promise<{ accessToken: string }> {
    try {
      return { accessToken: await this.auth.accessToken() };
    } catch (error) {
      if (error instanceof NotSignedInError) throw new UnauthorizedException(error.message);
      throw error;
    }
  }

  @Put('device')
  @HttpCode(204)
  device(@Body() body: unknown): void {
    const report = v.safeParse(DeviceSchema, body);
    if (!report.success) throw new BadRequestException('Report the device as { deviceId }.');
    this.music.useDevice(report.output.deviceId);
  }
}
