import type { ValidChatModel } from '../config/config.entity';

export const ANSWERER = Symbol('ANSWERER');

export interface AskTurn {
  question: string;
  answer: string;
}

export interface AnswerInput {
  model: ValidChatModel;
  sourceTitle: string;
  sourceText: string;
  history: AskTurn[];
  question: string;
}

export interface Answerer {
  answer(input: AnswerInput): Promise<string>;
}
