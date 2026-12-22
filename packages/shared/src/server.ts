/**
 * Valibot schemas for what clients send. Only the server imports this entry,
 * so phones never download Valibot (#31). The main entry derives its types
 * from these schemas with type-only imports.
 */
import * as v from 'valibot';
import { DISPLAYS } from './index.js';

export const DisplayAuthSchema = v.object({
  display: v.picklist(DISPLAYS),
});

export const CommandSchema = v.variant('type', [
  v.object({ type: v.literal('listPlaylists') }),
  v.object({ type: v.literal('pickPlaylist'), playlistId: v.pipe(v.string(), v.nonEmpty()) }),
  v.object({ type: v.literal('startSession') }),
  v.object({ type: v.literal('backToSetup') }),
]);
