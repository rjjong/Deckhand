// Usage: node scripts/benchmark-judge.mjs academy.json Wizards.txt [--answers]
// --answers runs the configured local model sequentially, with no production cache or player quota.
import { readFile } from 'node:fs/promises';
import { indexRules } from '../server/services/judge-sources.mjs';
import {
  clean,
  userMessage,
  systemPrompt,
  askJudge,
  validateRuling,
} from '../server/services/judge.mjs';
import assert from 'node:assert/strict';
const [catalog, official, mode] = process.argv.slice(2);
const data = JSON.parse(await readFile(catalog, 'utf8'));
const published = new Map(
  [...(await readFile(official, 'utf8')).matchAll(/^(\d+\.\d+[a-z]?)\.? (.+)/gm)].map((m) => [
    m[1],
    m[2].trim(),
  ]),
);
const cases = (await readFile(new URL('../benchmarks/judge.txt', import.meta.url), 'utf8'))
  .trim()
  .split(/\r?\n/);
assert.equal(new Set(cases).size, 100);
const search = indexRules(data);
let all = 0,
  any = 0,
  correct = 0,
  confidentWrong = 0;
for (const line of cases) {
  const [, refs, key, q] = line.match(/^([\d.,a-z]+) ([YN]) (.+)$/);
  const ids = refs.split(',');
  for (const id of ids) {
    assert.ok(published.has(id), id);
    assert.equal(data[id]?.ruleText, published.get(id), id);
  }
  const rules = search(q, [], []);
  const matched = ids.filter((id) => rules.some((r) => r.n === id));
  all += Number(matched.length === ids.length);
  any += Number(matched.length > 0);
  if (matched.length !== ids.length) console.log('miss', refs, q.slice(0, 40));
  if (mode !== '--answers') continue;
  const read = [];
  const sys = systemPrompt();
  const prompt = userMessage(clean({ q, rules }), 9000 - sys.length, read);
  const out = await askJudge(process.env, fetch, sys, prompt);
  if (out.error) throw Error(out.error);
  validateRuling(out, read, true);
  const hit = out.answer.match(/^(yes|no)\b/i)?.[1][0].toUpperCase() === key;
  correct += Number(hit);
  confidentWrong += Number(!hit && out.confident);
  console.log(JSON.stringify({ q, key, hit, ...out }));
}
console.log({
  cases: cases.length,
  all,
  any,
  ...(mode === '--answers' ? { correct, confidentWrong } : {}),
});
