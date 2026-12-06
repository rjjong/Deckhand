import test from 'node:test';
import assert from 'node:assert/strict';
import { clean as cleanJudge, systemPrompt as judgePrompt } from '../server/services/judge.mjs';

test('AI Judge normalizes obsolete language choices to English', () => {
  for (const lang of [undefined, 'en', 'nl']) {
    assert.equal(cleanJudge({ q: 'Can I cast this?', lang }).lang, 'en');
    assert.match(judgePrompt(lang), /(?:Write|Reply) in English/);
    assert.doesNotMatch(judgePrompt(lang), /Dutch/);
  }
});
