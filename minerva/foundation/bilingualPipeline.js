'use strict';

require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

/**
 * bilingualPipeline.js
 * Shared Arabic/English NLP wrapper backed by Anthropic Claude.
 */

const MODEL = 'claude-sonnet-4-20250514';

const SYSTEM_PROMPT =
  'You are a bilingual Arabic/English government analyst. ' +
  'Detect the input language, extract key themes, entities, and sentiment. ' +
  'Return JSON: {detectedLang, themes[], entities[], sentiment, translation}';

let _client = null;

function getClient() {
  if (!_client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not set in the environment.');
    }
    _client = new Anthropic({ apiKey });
  }
  return _client;
}

/**
 * Processes text through the bilingual NLP pipeline.
 *
 * @param {string} text       - The raw Arabic or English text to analyse.
 * @param {'ar'|'en'} targetLang - The desired output/translation language.
 * @returns {Promise<{
 *   detectedLang: string,
 *   themes: string[],
 *   entities: string[],
 *   sentiment: string,
 *   translation: string
 * }>}
 */
async function processText(text, targetLang) {
  const client = getClient();

  const userMessage =
    `Analyse the following text and translate it to ${targetLang === 'ar' ? 'Arabic' : 'English'}.\n\n` +
    `Text:\n${text}`;

  const message = await client.messages.create({
    model: MODEL,
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: userMessage,
      },
    ],
  });

  const rawContent = message.content[0].text.trim();

  // Strip markdown code fences if the model wraps output in ```json ... ```
  const jsonString = rawContent.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error(`bilingualPipeline: failed to parse model JSON response.\nRaw: ${rawContent}`);
  }

  // Validate expected fields
  const required = ['detectedLang', 'themes', 'entities', 'sentiment', 'translation'];
  for (const field of required) {
    if (!(field in parsed)) {
      throw new Error(`bilingualPipeline: missing field "${field}" in model response.`);
    }
  }

  return parsed;
}

module.exports = { processText };
