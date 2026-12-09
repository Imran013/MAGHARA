import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ overrideConfigFile: 'eslint.config.mjs' });

async function rules(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

const APP = 'src/server/cart/index.ts';

describe('VC-M0-13 static bans (SEC-15, 18, 19, 88)', () => {
  it("bans 'use server'", async () => {
    expect(
      await rules('src/app/actions.ts', "'use server';\nexport async function a() {}\n"),
    ).toContain('no-restricted-syntax');
    expect(await rules('src/app/actions.ts', 'export async function a() {}\n')).not.toContain(
      'no-restricted-syntax',
    );
  });

  it('bans eval, indirect eval, implied eval and new Function', async () => {
    expect(await rules(APP, "export const a = eval('1');\n")).toContain('no-eval');
    expect(await rules(APP, "export const a = globalThis.eval('1');\n")).toContain('no-eval');
    expect(await rules(APP, "export const a = new Function('return 1');\n")).toContain(
      'no-new-func',
    );
    expect(await rules(APP, "setTimeout('alert(1)', 0);\nexport {};\n")).toContain(
      'no-implied-eval',
    );
  });

  it.each(['child_process', 'node:child_process'])('bans importing %s in src/**', async (name) => {
    expect(await rules(APP, `import { exec } from '${name}';\nexport const a = exec;\n`)).toContain(
      'no-restricted-imports',
    );
    expect(
      await rules(
        'src/app/x/route.ts',
        `import { exec } from '${name}';\nexport const a = exec;\n`,
      ),
    ).toContain('no-restricted-imports');
  });

  it.each([
    "export const m = () => import('node:child_process');\n",
    "export const m = () => import('child_process');\n",
    'export const m = () => import(`node:child_process`);\n',
    "export const m = require('child_process');\n",
    "export const m = require('node:child_process');\n",
    'export const m = require(`child_process`);\n',
  ])('bans dynamic child_process loading: %s', async (code) => {
    expect(await rules(APP, code)).toContain('no-restricted-syntax');
    expect(await rules('src/app/x/route.ts', code)).toContain('no-restricted-syntax');
    expect(await rules('src/server/shared/json-ld.ts', code)).toContain('no-restricted-syntax');
  });

  it('allows importing unrelated modules dynamically', async () => {
    expect(await rules(APP, "export const m = () => import('node:path');\n")).not.toContain(
      'no-restricted-syntax',
    );
  });

  it.each([
    ['member reference', 'export const f = sql.raw;\n'],
    ['bracket access', "export const q = sql['raw']('select 1');\n"],
    ['template bracket access', "export const q = sql[`raw`]('select 1');\n"],
    ['destructuring', "const { raw } = sql;\nexport const q = raw('select 1');\n"],
    ['destructuring with literal key', "const { 'raw': r } = sql;\nexport const q = r('x');\n"],
    ['optional call', "export const q = sql?.raw('select 1');\n"],
    ['aliased call', "export const q = db.sql.raw('select 1');\n"],
  ])('bans sql.raw in every form: %s', async (_name, body) => {
    const code = `import { sql } from 'drizzle-orm';\nconst db = { sql };\nvoid db;\n${body}`;
    expect(await rules(APP, code)).toContain('no-restricted-syntax');
    expect(await rules('src/db/query.ts', code)).toContain('no-restricted-syntax');
  });

  it('bans sql.raw( outside the allowlist', async () => {
    const code = "import { sql } from 'drizzle-orm';\nexport const q = sql.raw('select 1');\n";
    expect(await rules('src/db/query.ts', code)).toContain('no-restricted-syntax');
    expect(await rules(APP, code)).toContain('no-restricted-syntax');
    expect(
      await rules(
        'src/db/query.ts',
        "import { sql } from 'drizzle-orm';\nexport const q = sql`select 1`;\n",
      ),
    ).not.toContain('no-restricted-syntax');
  });

  it('bans dangerouslySetInnerHTML in JSX and in props objects, except in the two helpers', async () => {
    const jsx =
      'export const A = ({ h }: { h: string }) => <div dangerouslySetInnerHTML={{ __html: h }} />;\n';
    const obj = "export const p = { dangerouslySetInnerHTML: { __html: 'x' } };\n";
    expect(await rules('src/components/ui/A.tsx', jsx)).toContain('no-restricted-syntax');
    expect(await rules('src/app/page.tsx', jsx)).toContain('no-restricted-syntax');
    expect(await rules(APP, obj)).toContain('no-restricted-syntax');
    expect(await rules('src/server/shared/json-ld.ts', obj)).not.toContain('no-restricted-syntax');
    expect(await rules('src/server/shared/render-markdown.ts', obj)).not.toContain(
      'no-restricted-syntax',
    );
  });

  it('keeps the other bans in force inside an allowlisted helper', async () => {
    expect(
      await rules('src/server/shared/json-ld.ts', "'use server';\nexport const a = 1;\n"),
    ).toContain('no-restricted-syntax');
  });
});

describe('SEC-88/SEC-18 extra bans and widened globs (MG-029 fix round)', () => {
  it.each([
    ["db.execute('select 1')", "export const q = db.execute('select 1');\n"],
    ['db.execute template', 'export const q = db.execute(`select ${x}`);\n'],
    ['db.execute concat', "export const q = db.execute('select ' + x);\n"],
    ['db?.execute', "export const q = db?.execute('select 1');\n"],
    ["db['execute']", "export const q = db['execute']('select 1');\n"],
    [
      'StringChunk import',
      "import { StringChunk } from 'drizzle-orm';\nexport const q = StringChunk;\n",
    ],
    ['SQL import', "import { SQL } from 'drizzle-orm';\nexport const q = SQL;\n"],
    [
      'createRequire import',
      "import { createRequire } from 'node:module';\nexport const q = createRequire;\n",
    ],
    ['getBuiltinModule', "export const q = process.getBuiltinModule('child_process');\n"],
    [
      'getBuiltinModule bracket',
      "export const q = process['getBuiltinModule']('child_process');\n",
    ],
    [
      'getBuiltinModule destructured',
      'const { getBuiltinModule } = process;\nexport const q = getBuiltinModule;\n',
    ],
    ['template-key destructuring', 'const { [`raw`]: r } = sql;\nexport const q = r;\n'],
  ])('bans %s', async (_name, code) => {
    const found = await rules(APP, code);
    expect(found.some((r) => r === 'no-restricted-syntax' || r === 'no-restricted-imports')).toBe(
      true,
    );
  });

  it('still allows db.execute with an sql tagged template', async () => {
    const code =
      "import { sql } from 'drizzle-orm';\nexport const q = db.execute(sql`select 1`);\n";
    expect(await rules(APP, code)).not.toContain('no-restricted-syntax');
  });

  it.each(['mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'])(
    'applies the bans to .%s files in src/**',
    async (ext) => {
      const code = "export const a = eval('1');\nexport const q = sql.raw('x');\n";
      const found = await rules(`src/server/cart/x.${ext}`, code);
      expect(found).toContain('no-eval');
      expect(found).toContain('no-restricted-syntax');
    },
  );

  it('inline disables stay ineffective in .mjs files under src/**', async () => {
    const [result] = await eslint.lintText(
      "// eslint-disable-next-line no-eval\nexport const a = eval('1');\n",
      {
        filePath: 'src/server/cart/x.mjs',
      },
    );
    expect((result?.messages ?? []).map((m) => m.ruleId)).toContain('no-eval');
  });
});

describe('relative deep imports are covered by the boundary rules', () => {
  const imports = async (file: string, spec: string) =>
    (await rules(file, `import { a } from '${spec}';\nexport const b = a;\n`)).filter(
      (r) => r === 'no-restricted-imports',
    ).length;

  it('app code: relative deep import into a server module is banned, the entry is allowed', async () => {
    expect(await imports('src/app/x/page.tsx', '../../../server/catalog/internal')).toBe(1);
    expect(await imports('src/app/x/page.tsx', '../../../server/catalog')).toBe(0);
  });

  it('server modules: ../other/internal is banned, ../other and ../config are allowed', async () => {
    expect(await imports('src/server/cart/index.ts', '../pricing/money')).toBe(1);
    expect(await imports('src/server/cart/index.ts', '../../server/pricing/money')).toBe(1);
    expect(await imports('src/server/cart/index.ts', '../pricing')).toBe(0);
    expect(await imports('src/server/cart/index.ts', '../config')).toBe(0);
    expect(await imports('src/server/cart/index.ts', './money')).toBe(0);
  });

  it('http/: ../shared/errors is banned, ../shared is allowed', async () => {
    expect(await imports('src/server/http/x.ts', '../shared/errors')).toBe(1);
    expect(await imports('src/server/http/x.ts', '../shared')).toBe(0);
  });

  it('components cannot reach server code relatively either', async () => {
    expect(await imports('src/components/ui/A.tsx', '../../server/catalog')).toBe(1);
  });
});

describe('inline disables cannot switch the bans off (SEC-88)', () => {
  it.each([
    ['eval', "// eslint-disable-next-line no-eval\nexport const a = eval('1');\n", 'no-eval'],
    [
      'sql.raw',
      "// eslint-disable-next-line no-restricted-syntax\nexport const q = sql.raw('x');\n",
      'no-restricted-syntax',
    ],
    [
      'bare disable',
      "// eslint-disable-next-line\nexport const q = sql.raw('x');\n",
      'no-restricted-syntax',
    ],
    [
      'block disable',
      "/* eslint-disable */\nexport const a = eval('1');\n/* eslint-enable */\n",
      'no-eval',
    ],
    [
      'child_process import',
      "// eslint-disable-next-line no-restricted-imports\nimport { exec } from 'child_process';\nexport const a = exec;\n",
      'no-restricted-imports',
    ],
  ])('still reports %s in src/**', async (_name, code, rule) => {
    const [result] = await eslint.lintText(code, { filePath: APP });
    const errors = (result?.messages ?? []).filter((m) => m.severity === 2);
    expect(errors.map((m) => m.ruleId)).toContain(rule);
  });

  it('reports a directive that suppresses nothing as an error (outside src/**)', async () => {
    const code = '// eslint-disable-next-line no-eval\nexport const a = 1;\n';
    const [result] = await eslint.lintText(code, { filePath: 'tests/integration/http/x.test.ts' });
    const unused = (result?.messages ?? []).filter((m) => /unused eslint-disable/i.test(m.message));
    expect(unused.length).toBeGreaterThan(0);
    expect(unused.every((m) => m.severity === 2)).toBe(true);
  });
});
