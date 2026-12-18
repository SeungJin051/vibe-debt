import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_END_MARKER,
  AUTO_START_MARKER,
  extractGuardrails,
  extractWikilinks,
  parseFrontmatter,
  replaceAutoBlock,
  serializeFrontmatter,
} from '../scripts/lib/frontmatter.mjs';

test('parseFrontmatter and serializeFrontmatter round-trip scalars and arrays', () => {
  const input = [
    '---',
    'vibedebt_type: flow',
    'repo: company/mcp-gateway',
    'layer: [fe, boundary, be]',
    'source_files:',
    '  - src/server.ts',
    '  - src/gateway/router.ts',
    'source_commit: a1b2c3d',
    'updated_at: 2026-12-18',
    'tags: [mcp, gateway]',
    'custom_key: keep-me',
    '---',
    '',
    '# Flow: tools/call',
    '',
    'Body text',
    '',
  ].join('\n');

  const parsed = parseFrontmatter(input);
  assert.equal(parsed.hasFrontmatter, true);
  assert.equal(parsed.data.vibedebt_type, 'flow');
  assert.deepEqual(parsed.data.layer, ['fe', 'boundary', 'be']);
  assert.deepEqual(parsed.data.source_files, ['src/server.ts', 'src/gateway/router.ts']);
  assert.equal(parsed.data.custom_key, 'keep-me');

  const serialized = serializeFrontmatter(parsed.data, parsed.body);
  const reparsed = parseFrontmatter(serialized);
  assert.deepEqual(reparsed.data, parsed.data);
  assert.match(reparsed.body, /# Flow: tools\/call/);
});

test('extractWikilinks ignores fenced code blocks and inline code', () => {
  const md = [
    'Connected to [[gateway-router]] and [[MCP Protocol|MCP Spec]].',
    'Inline code `arr[[0]]` and `[[not-a-link]]` should be ignored.',
    '```ts',
    'const x = matrix[[1]]; // [[also-ignored]]',
    '```',
    'And [[FE-BE Error Contract#timeouts]].',
  ].join('\n');

  const links = extractWikilinks(md);
  assert.deepEqual(links, ['gateway-router', 'MCP Protocol', 'FE-BE Error Contract']);
});

test('replaceAutoBlock preserves surrounding human text and rejects broken markers', () => {
  const body = `# Module: router\n\n${AUTO_START_MARKER}\nold content\n${AUTO_END_MARKER}\n\n## My Notes\nDo not lose this Korean note: 레거시 주의!\n`;
  const updated = replaceAutoBlock(body, 'new auto content');

  assert.match(updated, /new auto content/);
  assert.doesNotMatch(updated, /old content/);
  assert.match(updated, /Do not lose this Korean note: 레거시 주의!/);

  assert.throws(() => replaceAutoBlock('# No markers here\nhello', 'x'), /Missing or malformed/);
});

test('extractGuardrails collects bullets from English and Korean guardrail headings', () => {
  const body = [
    '# Module: gateway',
    '',
    '## My Notes & Trade-offs',
    '- Not a guardrail',
    '',
    '## Guardrails',
    '<!-- comment -->',
    '- Never call legacyFetch() in new handlers',
    '- Always enforce 15s timeout on upstream RPC',
    '',
    '## 레거시 주의점 (Guardrails)',
    '- 에러 바디를 삼키는 구버전 래퍼 사용 금지',
  ].join('\n');

  const rules = extractGuardrails(body);
  assert.deepEqual(rules, [
    'Never call legacyFetch() in new handlers',
    'Always enforce 15s timeout on upstream RPC',
    '에러 바디를 삼키는 구버전 래퍼 사용 금지',
  ]);
});
