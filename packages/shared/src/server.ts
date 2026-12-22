/**
 * Valibot schemas for what clients send. Only the server imports this entry,
 * so phones never download Valibot (ADR 0003).
 */
import * as v from 'valibot';
import { DISPLAYS, type Command, type DisplayAuth } from './index.js';

export const DisplayAuthSchema = v.object({
  display: v.picklist(DISPLAYS),
}) satisfies v.GenericSchema<unknown, DisplayAuth>;

export const CommandSchema = v.variant('type', [
  v.object({ type: v.literal('startSession') }),
]) satisfies v.GenericSchema<unknown, Command>;
