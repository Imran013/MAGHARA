import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const serverDeepImport = {
  group: ['@/server/*/**'],
  message:
    'Import server modules only through their public entry (@/server/<module>), never deep paths (repo-structure §3 rules 1-2).',
};
// Relative paths reach the same files, so they are covered too.
const serverDeepRelative = {
  group: ['../**/server/*/**'],
  message: 'Relative deep imports into server modules are banned too; use the module entry.',
};
// Inside src/server/<module>/*.ts, `../x/y` always escapes the module into another one's internals.
const siblingDeepRelative = {
  group: ['../*/**'],
  message: 'Import another server module through its entry (../<module>), never its internals.',
};
const dbImport = {
  group: ['@/db', '@/db/**'],
  message: 'Only src/db/** and src/server/** may import the database layer (rules 4-5).',
};
const drizzle = {
  group: ['drizzle-orm', 'drizzle-orm/**', 'drizzle-kit'],
  message: 'Only src/db/** and src/server/** import Drizzle (rule 5).',
};
// SEC-88: no process spawning from application code.
const childProcessPaths = [
  ...['child_process', 'node:child_process'].map((name) => ({
    name,
    message: 'child_process is banned in src/** (SEC-88).',
  })),
  // Raw SQL fragments built by hand bypass bind parameters (SEC-18).
  ...['drizzle-orm', 'drizzle-orm/sql'].map((name) => ({
    name,
    importNames: ['StringChunk', 'SQL'],
    message:
      'StringChunk and SQL build raw SQL and are banned (SEC-18). Use the sql tagged template.',
  })),
  // createRequire would reopen require('child_process') behind the dynamic-load selectors.
  ...['module', 'node:module'].map((name) => ({
    name,
    importNames: ['createRequire'],
    message: 'createRequire is banned in src/** (SEC-88).',
  })),
];

const restricted = (patterns = []) => [
  'error',
  { paths: childProcessPaths, patterns: patterns.filter(Boolean) },
];

// --- SEC-15/18/19/88 syntax bans -------------------------------------------------------------
const USE_SERVER = {
  selector: "ExpressionStatement[directive='use server']",
  message: "Server Actions are banned (ADR-004, SEC-15): do not use 'use server'.",
};
const SQL_RAW_MESSAGE =
  'sql.raw is banned (SEC-18) in any form: call, reference, computed key or destructuring. Use the sql tagged template or builders.';
const SQL_RAW = [
  // sql.raw, sql.raw(...), sql?.raw
  { selector: "MemberExpression[computed=false][property.name='raw']", message: SQL_RAW_MESSAGE },
  // sql['raw'], sql[`raw`]
  { selector: "MemberExpression[computed=true][property.value='raw']", message: SQL_RAW_MESSAGE },
  {
    selector:
      "MemberExpression[computed=true][property.type='TemplateLiteral'][property.quasis.0.value.cooked='raw']",
    message: SQL_RAW_MESSAGE,
  },
  // const { raw } = sql; const { 'raw': r } = sql
  { selector: "ObjectPattern > Property[key.name='raw']", message: SQL_RAW_MESSAGE },
  { selector: "ObjectPattern > Property[key.value='raw']", message: SQL_RAW_MESSAGE },
];
const SQL_RAW_STRING_MESSAGE =
  'db.execute accepts only sql tagged templates or builders, never a string, template or concatenation (SEC-18).';
const LOADER_MESSAGE =
  'createRequire and getBuiltinModule can load banned modules (child_process) and are banned (SEC-88).';
SQL_RAW.push(
  {
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.property.name='execute'][arguments.0.type=/^(?:Literal|TemplateLiteral|BinaryExpression)$/]",
    message: SQL_RAW_STRING_MESSAGE,
  },
  {
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.computed=true][callee.property.value='execute'][arguments.0.type=/^(?:Literal|TemplateLiteral|BinaryExpression)$/]",
    message: SQL_RAW_STRING_MESSAGE,
  },
  // const { [`raw`]: r } = sql
  {
    selector: "ObjectPattern > Property[computed=true][key.type='TemplateLiteral']",
    message: SQL_RAW_MESSAGE,
  },
  { selector: "MemberExpression[property.name='getBuiltinModule']", message: LOADER_MESSAGE },
  { selector: "MemberExpression[property.value='getBuiltinModule']", message: LOADER_MESSAGE },
  { selector: "Property[key.name='getBuiltinModule']", message: LOADER_MESSAGE },
  { selector: "Property[key.value='getBuiltinModule']", message: LOADER_MESSAGE },
  { selector: "MemberExpression[property.name='createRequire']", message: LOADER_MESSAGE },
  { selector: "Property[key.name='createRequire']", message: LOADER_MESSAGE },
);
const CHILD_PROCESS_RE = '/^(?:node:)?child_process(?:\\/.*)?$/';
// no-restricted-imports only sees static imports; these cover import() and require().
const CHILD_PROCESS_DYNAMIC = [
  {
    selector: `ImportExpression[source.value=${CHILD_PROCESS_RE}]`,
    message: 'child_process is banned in src/** (SEC-88).',
  },
  {
    selector: `ImportExpression[source.type='TemplateLiteral'][source.quasis.0.value.cooked=${CHILD_PROCESS_RE}]`,
    message: 'child_process is banned in src/** (SEC-88).',
  },
  {
    selector: `CallExpression[callee.name='require'][arguments.0.value=${CHILD_PROCESS_RE}]`,
    message: 'child_process is banned in src/** (SEC-88).',
  },
  {
    selector: `CallExpression[callee.name='require'][arguments.0.type='TemplateLiteral'][arguments.0.quasis.0.value.cooked=${CHILD_PROCESS_RE}]`,
    message: 'child_process is banned in src/** (SEC-88).',
  },
];
const DANGEROUS_HTML = [
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is allowed only in renderMarkdown and jsonLdScript (SEC-19).',
  },
  {
    selector: "Property[key.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is allowed only in renderMarkdown and jsonLdScript (SEC-19).',
  },
  {
    selector: "Property[key.value='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is allowed only in renderMarkdown and jsonLdScript (SEC-19).',
  },
];
const syntaxRule = (...groups) => ['error', ...groups.flat()];

/** Reviewed exceptions. Adding a file here needs security-engineer approval. */
const SQL_RAW_ALLOWLIST = [];
const DANGEROUS_HTML_ALLOWLIST = [
  'src/server/shared/json-ld.ts',
  'src/server/shared/render-markdown.{ts,tsx}',
];

const SRC_FILES = ['src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'];

const config = [
  // A disable comment that suppresses nothing is dead weight and hides drift.
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'coverage/**',
      'next-env.d.ts',
      '.claude/**',
      'docs/**',
    ],
  },
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': true, 'ts-expect-error': 'allow-with-description' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  // SEC-88: eval, new Function, child_process, 'use server', sql.raw, dangerouslySetInnerHTML.
  {
    files: SRC_FILES,
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-imports': restricted(),
      'no-restricted-syntax': syntaxRule(
        [USE_SERVER],
        CHILD_PROCESS_DYNAMIC,
        SQL_RAW,
        DANGEROUS_HTML,
      ),
    },
  },
  // SEC-88: inline directives cannot switch the bans off in application code. A reviewed exception
  // goes into the allowlists above, which needs security-engineer approval.
  {
    files: SRC_FILES,
    linterOptions: { noInlineConfig: true },
  },
  ...(SQL_RAW_ALLOWLIST.length > 0
    ? [
        {
          files: SQL_RAW_ALLOWLIST,
          rules: {
            'no-restricted-syntax': syntaxRule([USE_SERVER], CHILD_PROCESS_DYNAMIC, DANGEROUS_HTML),
          },
        },
      ]
    : []),
  {
    files: DANGEROUS_HTML_ALLOWLIST,
    rules: { 'no-restricted-syntax': syntaxRule([USE_SERVER], CHILD_PROCESS_DYNAMIC, SQL_RAW) },
  },
  // Rule 1 + 5: pages, handlers, components use module entry points only; no Drizzle/db.
  {
    files: ['src/app/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restricted([
        serverDeepImport,
        serverDeepRelative,
        dbImport,
        drizzle,
      ]),
    },
  },
  // Rule 4: client-side component code never imports server code at all.
  {
    files: ['src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restricted([
        {
          group: ['@/server', '@/server/**', '../**/server', '../**/server/**'],
          message: 'Components must not import server code (rule 4).',
        },
        dbImport,
        drizzle,
        { group: ['server-only'], message: 'Components must not import server-only modules.' },
      ]),
    },
  },
  // Rules 2 + 3: server modules use other modules via entry point only; no Next/React outside http/.
  {
    files: ['src/server/**/*.ts'],
    ignores: ['src/server/http/**'],
    rules: {
      'no-restricted-imports': restricted([
        serverDeepImport,
        serverDeepRelative,
        {
          group: ['next', 'next/*', 'react', 'react-dom', 'react/*'],
          message: 'src/server (except http/) must not import next/* or React (rule 3).',
        },
      ]),
    },
  },
  {
    files: ['src/server/http/**/*.ts'],
    rules: {
      'no-restricted-imports': restricted([serverDeepImport, serverDeepRelative]),
    },
  },
  // Relative escapes from one level inside a module (src/server/<module>/*.ts).
  {
    files: ['src/server/*/*.ts'],
    ignores: ['src/server/http/**'],
    rules: {
      'no-restricted-imports': restricted([
        serverDeepImport,

        siblingDeepRelative,
        {
          group: ['next', 'next/*', 'react', 'react-dom', 'react/*'],
          message: 'src/server (except http/) must not import next/* or React (rule 3).',
        },
      ]),
    },
  },
  {
    files: ['src/server/http/*.ts'],
    rules: {
      'no-restricted-imports': restricted([serverDeepImport, siblingDeepRelative]),
    },
  },
  // S0.10: no hardcoded UI text; strings come from src/messages/*.json via next-intl.
  {
    files: ['src/app/**/*.tsx', 'src/components/**/*.tsx'],
    rules: { 'react/jsx-no-literals': ['error', { noStrings: false, allowedStrings: [] }] },
  },
  {
    files: ['**/*.test.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
];

export default config;
