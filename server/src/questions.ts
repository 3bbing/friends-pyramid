import { randomInt } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Question } from './db';

const QuestionSchema = z.object({
  question: z.string().trim().min(1), optionA: z.string().trim().min(1), optionB: z.string().trim().min(1),
}).strict();
const QuestionsSchema = z.array(QuestionSchema);
export type Pools = Map<string, Question[]>;
export const defaultQuestionsDirectory = fileURLToPath(new URL('../../questions/', import.meta.url));

export class NotEnoughQuestionsError extends Error {
  readonly code = 'NOT_ENOUGH_QUESTIONS';
  constructor(required: number, available: number) {
    super(`Zu wenige Fragen im Pool: ${required} benötigt, ${available} vorhanden`);
  }
}

export function loadPools(directory = defaultQuestionsDirectory): Pools {
  const pools: Pools = new Map();
  for (const file of readdirSync(directory).filter(name => name.endsWith('.json')).sort()) {
    const id = file === 'questions.json' ? 'standard' : file.slice(0, -5);
    const data = JSON.parse(readFileSync(join(directory, file), 'utf8'));
    pools.set(id, QuestionsSchema.parse(data));
  }
  return pools;
}

export function drawCards(questions: Question[], depth: number, randomIndex: (max: number) => number = randomInt): Question[] {
  const count = depth * (depth + 1) / 2;
  if (questions.length < count) throw new NotEnoughQuestionsError(count, questions.length);
  const shuffled = [...questions];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, count);
}
