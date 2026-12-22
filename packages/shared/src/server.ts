/**
 * Valibot schemas for what clients send. Only the server imports this entry,
 * so phones never download Valibot (#31). The main entry derives its types
 * from these schemas with type-only imports.
 */
import * as v from 'valibot';
import { DISPLAYS, FIXED_OFFSET_SECONDS, ROUND_LENGTH_SECONDS, START_POSITIONS } from './index.js';

export const DisplayAuthSchema = v.object({
  display: v.picklist(DISPLAYS),
});

export const RoundSettingsSchema = v.object({
  roundLengthSeconds: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(ROUND_LENGTH_SECONDS.min),
    v.maxValue(ROUND_LENGTH_SECONDS.max),
    v.multipleOf(ROUND_LENGTH_SECONDS.step),
  ),
  /** Only a `fixed` start uses it, but it is kept so switching back restores it. */
  fixedOffsetSeconds: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(FIXED_OFFSET_SECONDS.min),
    v.maxValue(FIXED_OFFSET_SECONDS.max),
    v.multipleOf(FIXED_OFFSET_SECONDS.step),
  ),
  startPosition: v.picklist(START_POSITIONS),
});

export const CommandSchema = v.variant('type', [
  v.object({ type: v.literal('listPlaylists') }),
  v.object({ type: v.literal('pickPlaylist'), playlistId: v.pipe(v.string(), v.nonEmpty()) }),
  v.object({ type: v.literal('startSession') }),
  v.object({ type: v.literal('backToSetup') }),
  v.object({ type: v.literal('setRoundSettings'), settings: RoundSettingsSchema }),
]);
