// Keeps UI copy short: a hint states a range, unit, default, consequence or something to type, and the
// explanations live in the docs (see lib/docsLinks.ts). This fails when a piece of visible text grows past
// MAX_WORDS, so a paragraph has to be argued for in ALLOWED rather than slipping in.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const MAX_WORDS = 20;

// "file:first words of the text" → why it may run long. Keep this list short.
const ALLOWED: Record<string, string> = {};

function allowedBy(key: string, line: string): boolean {
  const cut = key.indexOf(':');
  const [file, start] = [key.slice(0, cut), key.slice(cut + 1).trim()];
  return line.startsWith(`${file}:`) && line.includes(`) ${start}`);
}

// Every source file under src/, read as text; tests and test kits are not UI.
const SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../**/*TestKit.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const words = (text: string) => text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
// A string is prose when it reads like a phrase: three lowercase words in a row.
const isProse = (text: string) => /[a-z]{2,} [a-z]{2,} [a-z]{2,}/.test(text);

/** The visible text of a JSX element: its text children and the inline elements inside it. */
function jsxText(node: ts.Node): string {
  if (ts.isJsxText(node)) return node.text;
  if (ts.isJsxExpression(node)) {
    const e = node.expression;
    if (e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))) return e.text;
    return e ? ' X ' : '';
  }
  if (ts.isJsxElement(node)) return node.children.map(jsxText).join('');
  if (ts.isJsxSelfClosingElement(node)) return ' X ';
  if (ts.isJsxFragment(node)) return node.children.map(jsxText).join('');
  return '';
}

function longTexts([path, text]: [string, string]): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    let text: string | null = null;
    if (ts.isJsxElement(node) && node.children.some((c) => ts.isJsxText(c) && c.text.trim() !== '')) {
      text = jsxText(node);
    } else if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      !ts.isImportDeclaration(node.parent) &&
      !ts.isExportDeclaration(node.parent)
    ) {
      text = isProse(node.text) ? node.text : null;
    } else if (ts.isTemplateExpression(node)) {
      const joined = [node.head.text, ...node.templateSpans.map((s) => `X ${s.literal.text}`)].join(' ');
      text = isProse(joined) ? joined : null;
    }
    if (text !== null && words(text) > MAX_WORDS) {
      const squashed = squash(text);
      found.push(`${path.replace(/^\.\.\//, '')}: (${words(squashed)}w) ${squashed}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('UI prose budget', () => {
  it(`keeps every piece of visible text to ${MAX_WORDS} words or fewer`, () => {
    // A glob that matched nothing would pass vacuously.
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    const over = Object.entries(SOURCES)
      .flatMap(longTexts)
      .filter((line) => !Object.keys(ALLOWED).some((key) => allowedBy(key, line)));
    expect(over.join('\n')).toBe('');
  });
});
