import type { AppConfig } from '../../config/env.js';
import { GeminiProvider } from './geminiProvider.js';
import { OpenAIProvider } from './openaiProvider.js';
import { RuleBasedProvider } from './ruleBasedProvider.js';
import type { AiProvider } from './types.js';

export function createAiProvider(config: AppConfig): AiProvider {
  const ruleBased = new RuleBasedProvider();

  if (config.OPENAI_API_KEY.trim()) {
    return new OpenAIProvider({
      apiKey: config.OPENAI_API_KEY.trim(),
      model: config.OPENAI_MODEL,
      fallbackProvider: ruleBased,
    });
  }

  if (config.GEMINI_API_KEY.trim()) {
    return new GeminiProvider({
      apiKey: config.GEMINI_API_KEY.trim(),
      model: config.GEMINI_MODEL,
      fallbackProvider: ruleBased,
    });
  }

  return ruleBased;
}
