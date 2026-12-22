import { z } from 'zod';

export const ChoiceSchema = z.enum(['A', 'B']);
export const PhaseSchema = z.enum(['LOBBY_WAITING', 'ROUND_ACTIVE', 'ROUND_REVEAL', 'GAME_FINISHED']);
export const HelloSchema = z.object({ type: z.literal('hello'), gameId: z.uuid(), token: z.string().min(1) });
export const IntentSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start') }),
  z.object({ action: z.literal('answer'), cardId: z.uuid(), choice: ChoiceSchema }),
  z.object({ action: z.literal('force_reveal') }),
  z.object({ action: z.literal('next_round') }),
]);
export const ClientMessageSchema = z.discriminatedUnion('type', [
  HelloSchema,
  z.object({ type: z.literal('intent'), intent: IntentSchema }),
]);
export const PublicCardSchema = z.object({
  id: z.uuid(), position: z.number().int(), question: z.string().optional(),
  optionA: z.string().optional(), optionB: z.string().optional(),
});
export const PublicStateSchema = z.object({
  id: z.uuid(), pool: z.string(), depth: z.number().int(), timerSeconds: z.number().int(),
  phase: PhaseSchema, roundIndex: z.number().int(), hostPlayerId: z.uuid().nullable(),
  revealAt: z.number().nullable(),
  players: z.array(z.object({ id: z.uuid(), name: z.string(), joinedAt: z.number() })),
  cards: z.array(PublicCardSchema),
  answers: z.array(z.object({ cardId: z.uuid(), playerId: z.uuid(), choice: ChoiceSchema })),
  answeredPlayerIds: z.array(z.uuid()),
});
export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('state'), selfId: z.uuid(), state: PublicStateSchema }),
  z.object({ type: z.literal('error'), message: z.string() }),
  z.object({ type: z.literal('heartbeat') }),
]);
export type Intent = z.infer<typeof IntentSchema>;
export type PublicState = z.infer<typeof PublicStateSchema>;
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
export type Choice = z.infer<typeof ChoiceSchema>;
