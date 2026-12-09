import { readFileSync } from 'node:fs';
import { compareCatalogues } from './check-keys';

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../messages/${name}.json`, import.meta.url), 'utf8'));
const problems = compareCatalogues(load('az'), load('en'));
if (problems.length > 0) {
  console.error(`i18n:check failed (az vs en):\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('i18n:check ok');
