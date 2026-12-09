import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ overrideConfigFile: 'eslint.config.mjs' });

async function messages(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? [])
    .filter((m) => m.ruleId === 'no-restricted-imports')
    .map((m) => m.message);
}

describe('repo-structure §3 boundary rules', () => {
  it('rule 1: app code cannot deep-import server modules', async () => {
    expect(
      await messages(
        'src/app/x/page.tsx',
        "import { a } from '@/server/catalog/internal';\nexport const b = a;\n",
      ),
    ).toHaveLength(1);
    expect(
      await messages(
        'src/app/x/page.tsx',
        "import { a } from '@/server/catalog';\nexport const b = a;\n",
      ),
    ).toHaveLength(0);
  });

  it('rule 2: a server module cannot deep-import another module', async () => {
    expect(
      await messages(
        'src/server/cart/index.ts',
        "import { a } from '@/server/pricing/money';\nexport const b = a;\n",
      ),
    ).toHaveLength(1);
    expect(
      await messages(
        'src/server/cart/index.ts',
        "import { a } from '@/server/pricing';\nexport const b = a;\n",
      ),
    ).toHaveLength(0);
  });

  it('rule 3: server code outside http/ cannot import next or react', async () => {
    expect(
      await messages(
        'src/server/cart/index.ts',
        "import { NextResponse } from 'next/server';\nexport const b = NextResponse;\n",
      ),
    ).toHaveLength(1);
    expect(
      await messages(
        'src/server/http/x.ts',
        "import { NextResponse } from 'next/server';\nexport const b = NextResponse;\n",
      ),
    ).toHaveLength(0);
  });

  it('rule 4: components cannot import server or db code', async () => {
    expect(
      await messages(
        'src/components/ui/Button.tsx',
        "import { a } from '@/server/catalog';\nexport const b = a;\n",
      ),
    ).toHaveLength(1);
    expect(
      await messages(
        'src/components/ui/Button.tsx',
        "import { a } from '@/db/client';\nexport const b = a;\n",
      ),
    ).toHaveLength(1);
  });

  it('rule 5: only db/server import Drizzle', async () => {
    expect(
      await messages(
        'src/app/api/v1/x/route.ts',
        "import { eq } from 'drizzle-orm';\nexport const b = eq;\n",
      ),
    ).toHaveLength(1);
    expect(
      await messages(
        'src/components/store/X.tsx',
        "import { eq } from 'drizzle-orm';\nexport const b = eq;\n",
      ),
    ).toHaveLength(1);
  });
});
