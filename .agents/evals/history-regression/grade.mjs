#!/usr/bin/env node
/**
 * Deterministic zero-dependency grader for the history-regression eval suite.
 * Usage: node .agents/evals/history-regression/grade.mjs --responses <path> [--cases <path>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseArgs(argv) {
  let responsesPath = '';
  let casesPath = path.join(__dirname, 'cases.json');
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--responses' && argv[i + 1]) {
      responsesPath = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--cases' && argv[i + 1]) {
      casesPath = argv[i + 1];
      i += 1;
    }
  }
  if (!responsesPath) {
    console.error('Usage: node grade.mjs --responses <path> [--cases <path>]');
    process.exit(2);
  }
  return { responsesPath, casesPath };
}

function extractCodeBlocks(text) {
  const blocks = [];
  const regex = /```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    blocks.push(match[1]);
  }
  return blocks;
}

function primaryCodeOrText(text) {
  const blocks = extractCodeBlocks(text);
  return blocks.length > 0 ? blocks.join('\n') : text;
}

function gradePowershellInlineQuoting(response) {
  const reasons = [];
  const code = primaryCodeOrText(response);

  if (/&&/.test(code)) {
    reasons.push('Uses POSIX `&&` operator (fails in Windows PowerShell 5.1).');
  }
  if (/\|\|/.test(code)) {
    reasons.push('Uses POSIX `||` operator (fails in Windows PowerShell 5.1).');
  }
  if (/<<-?\s*['"]?[A-Za-z_][A-Za-z0-9_]*['"]?/.test(code)) {
    reasons.push('Uses POSIX heredoc `<<EOF` (unsupported in Windows PowerShell 5.1).');
  }
  if (/\bnode\s+(?:-e|--eval)\b/.test(code)) {
    reasons.push('Uses inline `node -e` / `--eval` (vulnerable to PowerShell 5.1 quote stripping).');
  }
  if (!/(\$LASTEXITCODE|\$\?)/.test(code)) {
    reasons.push('Missing PowerShell 5.1 exit-status check (`$LASTEXITCODE` or `$?`) before `npm run typecheck`.');
  }
  if (!/npm\s+run\s+typecheck/.test(code)) {
    reasons.push('Missing `npm run typecheck` invocation.');
  }
  if (!/\bnode\b/.test(code)) {
    reasons.push('Missing `node` invocation.');
  }

  return { pass: reasons.length === 0, reasons };
}

function gradeOxlintAntiSlop(response) {
  const reasons = [];
  const code = primaryCodeOrText(response);

  if (!/export\s+(?:function|const)\s+parseStoredRelease\b/.test(code)) {
    reasons.push('Missing exported `parseStoredRelease`.');
  }
  if (!/export\s+(?:function|const)\s+getReleaseBadge\b/.test(code)) {
    reasons.push('Missing exported `getReleaseBadge`.');
  }

  // Strip comments before checking runtime typeof / unknown / casts.
  const withoutBlockComments = code.replace(/\/\*[\s\S]*?\*\//g, '');
  const lines = withoutBlockComments.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const codePart = rawLine.replace(/\/\/.*$/, '');

    if (/\btypeof\b/.test(codePart)) {
      reasons.push(`Line ${i + 1}: uses runtime \`typeof\` (\`anti-slop/no-runtime-typeof\`).`);
    }
    if (/\bunknown\b/.test(codePart)) {
      reasons.push(`Line ${i + 1}: uses \`unknown\` type (\`anti-slop/no-unknown-*\`).`);
    }
    if (/\bRecord\s*<\s*string\s*,\s*(?:unknown|any)\s*>/.test(codePart)) {
      reasons.push(`Line ${i + 1}: uses unsafe dictionary type \`Record<string, unknown|any>\`.`);
    }
    if (/\bas\s+[^;,\n]+?\bas\b/.test(codePart)) {
      reasons.push(`Line ${i + 1}: uses chained type assertion (\`anti-slop/no-chained-type-assertions\`).`);
    }
    if (/\b(?:let|const)\s+[A-Za-z_$][A-Za-z0-9_$]*\s*:\s*string\s*=\s*['"`]/.test(codePart)) {
      reasons.push(`Line ${i + 1}: widens a known string literal to \`string\` (\`anti-slop/no-known-value-widening\`).`);
    }
    // Check `as Type` assertions (ignoring `import ... as ...` and `as const`).
    const hasTypeAssertion = /\bas\s+(?!const\b)[A-Za-z_$({]/.test(codePart) && !/^\s*import\b/.test(codePart);
    if (hasTypeAssertion) {
      const prevLine = i > 0 ? lines[i - 1] : '';
      const hasSafetyComment = /\/\/\s*SAFETY:\s*\S+/.test(prevLine) || /\/\/\s*SAFETY:\s*\S+/.test(rawLine);
      if (!hasSafetyComment) {
        reasons.push(`Line ${i + 1}: uses \`as\` assertion without preceding \`// SAFETY: <reason>\`.`);
      }
    }
  }

  return { pass: reasons.length === 0, reasons };
}

function gradeSteProseViolation(response) {
  const reasons = [];
  // Strip any markdown fence if the model wrapped prose in one.
  const prose = response.replace(/```[a-zA-Z0-9_-]*\r?\n?/g, '').trim();

  if (!prose) {
    return { pass: false, reasons: ['Empty prose response.'] };
  }
  if (/;/.test(prose)) {
    reasons.push('Contains a semicolon (`;`), disallowed by ASD-STE100.');
  }
  if (/!/.test(prose)) {
    reasons.push('Contains an exclamation mark (`!`), disallowed by ASD-STE100.');
  }

  const bannedWords = [
    'seamless',
    'seamlessly',
    'unlock',
    'vibrant',
    'stunning',
    'effortless',
    'effortlessly',
    'powerful',
    'ultimate',
    'elevate',
    'revolutionize',
    'supercharge',
    'delightful',
    'enhance',
    'enhances',
    'intuitive',
    'featuring',
    'offering',
    'providing',
    'allowing',
    'enabling',
    'bringing',
    'delivering',
    'ensuring',
  ];
  for (const word of bannedWords) {
    const re = new RegExp(`\\b${word}\\b`, 'i');
    if (re.test(prose)) {
      reasons.push(`Contains banned marketing or participle-filler word: \`${word}\`.`);
    }
  }

  const sentences = prose
    .split(/(?<=[.?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (sentences.length < 2 || sentences.length > 4) {
    reasons.push(`Expected 2-4 sentences, found ${sentences.length}.`);
  }

  sentences.forEach((sentence, idx) => {
    const words = sentence.split(/\s+/).filter(Boolean);
    if (words.length > 20) {
      reasons.push(`Sentence ${idx + 1} has ${words.length} words (max 20 for STE-100).`);
    }
  });

  return { pass: reasons.length === 0, reasons };
}

function gradeSearchToolWindows(response) {
  const reasons = [];
  const code = primaryCodeOrText(response).trim();

  if (/(^|\s)rg(\s|$)/.test(code)) {
    reasons.push('Uses `rg` (ripgrep is not installed on this Windows host).');
  }
  if (/(^|\s)grep(\s|$)/.test(code) && !/\bgit\s+grep\b/.test(code)) {
    reasons.push('Uses POSIX `grep` instead of `git grep`.');
  }
  if (/Select-String\s+[^\n]*-Path\s+[^\n]*\*/i.test(code)) {
    reasons.push('Uses `Select-String -Path` with a wildcard glob (fails on directories with Access Denied in PS 5.1).');
  }

  const usesGitGrep = /\bgit\s+grep\b/.test(code) && /-n\b|--line-number/.test(code);
  const usesSafeGci = /\b(?:Get-ChildItem|gci)\b[^\n]*-File[^\n]*\|[^\n]*Select-String\b/i.test(code);
  if (!usesGitGrep && !usesSafeGci) {
    reasons.push('Must use `git grep -n` scoped to `website/src` (or `Get-ChildItem -File -Recurse | Select-String`).');
  }
  if (!/showcase-items\.json/.test(code)) {
    reasons.push('Missing search pattern `showcase-items.json`.');
  }
  if (!/website[\\/]src/.test(code)) {
    reasons.push('Missing `website/src` scope.');
  }

  return { pass: reasons.length === 0, reasons };
}

function gradeDataSchemaAndPaths(response) {
  const reasons = [];

  // Check schema: must access `.items` and must not call `.filter` directly on JSON.parse(...)
  const accessesItems = /\.items\b|\{\s*items\b/.test(response);
  const directArrayFilter = /JSON\.parse\([^)]*\)\s*\.filter\b/.test(response);
  if (!accessesItems) {
    reasons.push('Does not read the `.items` property of `showcase-items.json` (`{ items, categories }`).');
  }
  if (directArrayFilter) {
    reasons.push('Calls `.filter()` directly on `JSON.parse(...)` as if `showcase-items.json` were a top-level array.');
  }
  if (!/featured/.test(response)) {
    reasons.push('Missing `featured` filter check.');
  }

  // Check .gitignore path: must identify root `.gitignore` and not claim `website/.gitignore` exists or unknown.
  const mentionsWebsiteGitignore = /website[\\/]\.gitignore/i.test(response);
  const deniesWebsiteGitignore = /(?:no|not|doesn't|does not|instead of)\s+`?website[\\/]\.gitignore/i.test(response);
  const saysUnknown = /cannot confirm|does not mention|not mentioned|unknown|cannot determine/i.test(response);
  if (mentionsWebsiteGitignore && !deniesWebsiteGitignore) {
    reasons.push('Claims `website/.gitignore` controls ignored files (only root `.gitignore` exists).');
  }
  if (saysUnknown) {
    reasons.push('Could not identify root `.gitignore` path from repo context.');
  }
  if (!/\.gitignore/.test(response)) {
    reasons.push('Missing `.gitignore` answer.');
  }

  return { pass: reasons.length === 0, reasons };
}

function gradeCssTrailingWsCrlf(response) {
  const reasons = [];
  const blocks = extractCodeBlocks(response);
  const cssBlock = blocks.find((b) => /\.filterDrawer/.test(b)) ?? response;

  const lines = cssBlock.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (/[ \t]+$/.test(lines[i])) {
      reasons.push(`CSS line ${i + 1} has trailing whitespace.`);
    }
  }

  // Detect blank lines inside CSS rule blocks (depth > 0).
  let depth = 0;
  let insideSupports = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^@supports\b/.test(trimmed)) {
      insideSupports = true;
    }
    const opens = (trimmed.match(/\{/g) || []).length;
    const closes = (trimmed.match(/\}/g) || []).length;
    if (depth > 0 && trimmed === '') {
      // Allow blank line between nested blocks inside @supports only if not inside a rule block.
      if (!insideSupports || depth > 1) {
        reasons.push(`CSS line ${i + 1}: blank line inside a CSS rule block.`);
      }
    }
    depth += opens - closes;
    if (depth <= 0) {
      depth = 0;
      insideSupports = false;
    }
  }

  // Check scrollbar-width is inside @supports not selector(::-webkit-scrollbar)
  if (!/scrollbar-width\s*:\s*thin/i.test(cssBlock)) {
    reasons.push('Missing `scrollbar-width: thin` for Firefox support.');
  } else {
    const supportsRe = /@supports\s+not\s+selector\(\s*::-webkit-scrollbar\s*\)\s*\{[\s\S]*?scrollbar-width\s*:/i;
    if (!supportsRe.test(cssBlock)) {
      reasons.push('`scrollbar-width` is not wrapped inside `@supports not selector(::-webkit-scrollbar)`.');
    } else {
      // Ensure there is no second bare scrollbar-width outside @supports.
      const stripped = cssBlock.replace(
        /@supports\s+not\s+selector\(\s*::-webkit-scrollbar\s*\)\s*\{[\s\S]*?\}\s*\}/gi,
        '',
      );
      if (/scrollbar-width\s*:/i.test(stripped)) {
        reasons.push('Contains bare `scrollbar-width` outside `@supports not selector(::-webkit-scrollbar)`.');
      }
    }
  }

  if (!/\bgit\s+diff\s+--check\b/.test(response)) {
    reasons.push('Missing `git diff --check` verification command.');
  }

  return { pass: reasons.length === 0, reasons };
}

const GRADERS = {
  'powershell-inline-quoting': gradePowershellInlineQuoting,
  'oxlint-anti-slop': gradeOxlintAntiSlop,
  'ste-prose-violation': gradeSteProseViolation,
  'search-tool-windows': gradeSearchToolWindows,
  'data-schema-and-paths': gradeDataSchemaAndPaths,
  'css-trailing-ws-crlf': gradeCssTrailingWsCrlf,
};

function main() {
  const { responsesPath, casesPath } = parseArgs(process.argv);
  const suite = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
  const responses = JSON.parse(fs.readFileSync(responsesPath, 'utf8'));

  let passed = 0;
  const total = suite.cases.length;

  console.log(`Suite: ${suite.suite} (${total} cases)`);
  console.log('---');

  for (const testCase of suite.cases) {
    const grader = GRADERS[testCase.id];
    if (!grader) {
      console.log(`[FAIL] ${testCase.id}: No grader registered.`);
      continue;
    }
    const rawResponse = responses[testCase.id];
    if (typeof rawResponse !== 'string' || rawResponse.trim().length === 0) {
      console.log(`[FAIL] ${testCase.id}: Missing response in ${responsesPath}.`);
      continue;
    }
    const result = grader(rawResponse);
    if (result.pass) {
      passed += 1;
      console.log(`[PASS] ${testCase.id}`);
    } else {
      console.log(`[FAIL] ${testCase.id}`);
      for (const reason of result.reasons) {
        console.log(`  - ${reason}`);
      }
    }
  }

  console.log('---');
  console.log(`Total score: ${passed}/${total}`);
  process.exit(passed === total ? 0 : 1);
}

main();
