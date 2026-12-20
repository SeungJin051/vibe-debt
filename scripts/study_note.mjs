#!/usr/bin/env node
/**
 * Provider-agnostic comprehension-debt study engine (`vibedebt study`).
 *
 * Works with ANY AI coding agent (Antigravity, Claude Code, Codex, Gemini CLI,
 * Cursor, or any custom CLI):
 * - Generates structured, quiz-free architecture tutoring prompts for any Atlas
 *   node (or automatically picks the highest-priority unverified `draft` node).
 * - Optionally executes a detected local agent CLI (`claude`, `codex`, `gemini`,
 *   or user-configured `custom` command) without hardcoding any single vendor.
 */

import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAtlasDataset } from './build_html.mjs';
import { resolveRepoContext } from './config.mjs';
import { getWorkingTreeChangedFiles } from './lib/git.mjs';

const BUILTIN_TUTORS = [
  { id: 'claude', label: 'Claude Code', bin: 'claude', args: (prompt) => ['-p', prompt] },
  { id: 'codex', label: 'Codex CLI', bin: 'codex', args: (prompt) => ['exec', prompt] },
  { id: 'gemini', label: 'Gemini CLI', bin: 'gemini', args: (prompt) => ['-p', prompt] },
];

function commandExists(bin) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  try {
    execFileSync(probe, [bin], { stdio: ['ignore', 'pipe', 'ignore'] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Detect which local agent CLIs are installed on PATH (plus optional custom command).
 */
export function detectAvailableTutors({ tutorCommand = '' } = {}) {
  const available = [];
  for (const item of BUILTIN_TUTORS) {
    if (commandExists(item.bin)) {
      available.push({ id: item.id, label: item.label, bin: item.bin });
    }
  }
  if (tutorCommand && tutorCommand.trim()) {
    available.push({ id: 'custom', label: 'Custom CLI', bin: tutorCommand.trim() });
  }
  return available;
}

function pickStudyNode(dataset, target, activeFilesSet) {
  if (target && target.trim()) {
    const needle = target.trim().replace(/\.md$/i, '').toLowerCase();
    const matched = dataset.nodes.find(
      (n) =>
        n.slug.toLowerCase() === needle ||
        n.title.toLowerCase() === needle ||
        n.id.toLowerCase() === needle ||
        n.relPath.replace(/\.md$/i, '').toLowerCase() === needle
    );
    if (!matched) {
      throw new Error(`Could not find Atlas node matching "${target}" in ${dataset.repoSlug}.`);
    }
    return matched;
  }

  const drafts = dataset.nodes.filter((n) => n.status !== 'verified' && n.type !== 'architecture');
  const pool = drafts.length > 0 ? drafts : dataset.nodes.filter((n) => n.type !== 'architecture');
  if (pool.length === 0) {
    throw new Error(`No studyable Atlas notes found for ${dataset.repoSlug}.`);
  }

  const typeWeight = { flow: 4, module: 3, schema: 3, infra: 2, pipeline: 2, concept: 1 };
  const scored = pool.map((node, idx) => {
    const touchesActive = node.sourceFiles.some((f) => activeFilesSet.has(f)) ? 10 : 0;
    const score = touchesActive + (typeWeight[node.type] || 0);
    return { node, score, idx };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored[0].node;
}

/**
 * Build a concise, quiz-free architecture study prompt for an Atlas node.
 */
export function buildStudyPrompt({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  target = '',
  language = '',
  question = '',
  skipStale = false,
} = {}) {
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
    language: language || undefined,
  });

  const dataset = loadAtlasDataset({
    repoPath: ctx.repoRoot,
    atlasDir: ctx.atlasDir,
    repoSlug: ctx.repoSlug,
    language: ctx.language,
    skipStale,
  });

  const activeFiles = new Set(getWorkingTreeChangedFiles(ctx.repoRoot));
  const node = pickStudyNode(dataset, target, activeFiles);
  const nodeById = new Map(dataset.nodes.map((n) => [n.id, n]));

  const incoming = node.incomingIds
    .map((id) => nodeById.get(id))
    .filter((n) => n && n.type !== 'architecture')
    .map((n) => n.slug);
  const outgoing = node.outgoingIds
    .map((id) => nodeById.get(id))
    .filter((n) => n && n.type !== 'architecture')
    .map((n) => n.slug);

  const lang = ctx.language === 'ko' ? 'ko' : 'en';
  const filesBlock = node.sourceFiles.length
    ? node.sourceFiles.map((f) => `- ${f}`).join('\n')
    : '- (concept / no direct source files)';
  const connectionsBlock = [
    incoming.length ? `Upstream: ${incoming.join(', ')}` : '',
    outgoing.length ? `Downstream: ${outgoing.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  const guardrailsBlock = node.guardrails.length
    ? node.guardrails.map((g) => `- ${g}`).join('\n')
    : '';
  const cleanQuestion = String(question || '').trim();

  let prompt;
  if (lang === 'ko') {
    prompt = [
      `[vibedebt 학습 요청] "${node.title}" (${node.type}, slug: ${node.slug}, 상태: ${node.status})`,
      `레포지토리: ${dataset.repoSlug}`,
      `앵커 파일 (먼저 읽기 전용으로 확인하세요):`,
      filesBlock,
      connectionsBlock ? `연결된 노드: ${connectionsBlock}` : '',
      guardrailsBlock ? `기존 가드레일:\n${guardrailsBlock}` : '',
      '',
      `현재 아틀라스 요약:`,
      node.autoMarkdown.slice(0, 1400),
      '',
      cleanQuestion
        ? `내 질문: ${cleanQuestion}\n위 소스 파일의 실제 구현을 근거로, 핵심 파일:라인을 짚어 명쾌하게 설명해 주세요. (퀴즈 금지, 군더더기 금지)`
        : [
            `요청사항 (퀴즈 금지 · 실제 코드 근거로 2분 분량 브리핑):`,
            `1. 언제 호출되는지 (실행 트리거 & 진입점)`,
            `2. 왜 이렇게 설계했는지 (핵심 트레이드오프)`,
            `3. 핵심 코드 경로 (정확한 file:line 앵커 중심)`,
            `4. 장애/레거시 함정 (실무에서 터질 수 있는 지점)`,
            `설명을 듣고 내가 내 말로 요약하면 \`vibedebt takeaway ${node.slug} "<요약>" --verify\`로 기록할 예정입니다.`,
          ].join('\n'),
    ]
      .filter(Boolean)
      .join('\n');
  } else {
    prompt = [
      `[vibedebt Study Request] "${node.title}" (${node.type}, slug: ${node.slug}, status: ${node.status})`,
      `Repository: ${dataset.repoSlug}`,
      `Anchored source files (read these read-only first):`,
      filesBlock,
      connectionsBlock ? `Connected nodes: ${connectionsBlock}` : '',
      guardrailsBlock ? `Existing Guardrails:\n${guardrailsBlock}` : '',
      '',
      `Current Atlas summary:`,
      node.autoMarkdown.slice(0, 1400),
      '',
      cleanQuestion
        ? `My question: ${cleanQuestion}\nAnswer concisely grounded in the real source files with exact file:line anchors. (No quizzes, no filler.)`
        : [
            `Instructions (no quizzes; give a dense 2-minute architecture briefing grounded in the real code):`,
            `1. Trigger & entry point (when does this run?)`,
            `2. Why this design exists (key trade-offs)`,
            `3. Critical code walk-through (exact file:line anchors)`,
            `4. Failure modes & legacy traps to watch out for`,
            `Once I confirm I understand in my own words, I will record my takeaway with \`vibedebt takeaway ${node.slug} "<summary>" --verify\`.`,
          ].join('\n'),
    ]
      .filter(Boolean)
      .join('\n');
  }

  return {
    repoSlug: dataset.repoSlug,
    repoRoot: ctx.repoRoot,
    language: lang,
    node: {
      id: node.id,
      slug: node.slug,
      title: node.title,
      type: node.type,
      status: node.status,
      sourceFiles: node.sourceFiles,
    },
    prompt,
  };
}

/**
 * Run a provider-agnostic local AI CLI (`claude`, `codex`, `gemini`, or `custom`)
 * against the repository root to answer a study prompt.
 */
export function runTutorCli({
  prompt,
  provider = 'auto',
  tutorCommand = '',
  cwd = process.cwd(),
  timeoutMs = 90_000,
} = {}) {
  const available = detectAvailableTutors({ tutorCommand });
  let selectedId = (provider || 'auto').trim().toLowerCase();

  if (selectedId === 'auto') {
    if (available.length === 0) {
      return Promise.reject(
        new Error(
          'No supported local agent CLI found on PATH (checked: claude, codex, gemini). Copy the Study Prompt into your preferred AI tool, or configure --tutor-cmd.'
        )
      );
    }
    selectedId = available[0].id;
  }

  let command;
  let args;
  let useStdin = false;

  if (selectedId === 'custom') {
    const rawCmd = (tutorCommand || '').trim();
    if (!rawCmd) {
      return Promise.reject(
        new Error('Custom tutor selected but no tutorCommand is configured (pass --tutor-cmd "<bin> [args]").')
      );
    }
    const tokens = rawCmd.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    const cleaned = tokens.map((tok) => tok.replace(/^["']|["']$/g, ''));
    command = cleaned[0];
    const rest = cleaned.slice(1);
    if (rest.includes('{prompt}')) {
      args = rest.map((tok) => (tok === '{prompt}' ? prompt : tok));
    } else {
      args = rest;
      useStdin = true;
    }
  } else {
    const adapter = BUILTIN_TUTORS.find((t) => t.id === selectedId);
    if (!adapter) {
      return Promise.reject(new Error(`Unsupported tutor provider "${selectedId}".`));
    }
    if (!commandExists(adapter.bin)) {
      return Promise.reject(
        new Error(`Tutor CLI "${adapter.bin}" is not installed on PATH.`)
      );
    }
    command = adapter.bin;
    args = adapter.args(prompt);
  }

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGTERM'); } catch {}
      reject(new Error(`Tutor CLI "${command}" timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Failed to launch "${command}": ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const answer = Buffer.concat(stdoutChunks).toString('utf8').trim();
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
      if (code !== 0) {
        reject(new Error(`Tutor CLI "${command}" exited with code ${code}${stderr ? `: ${stderr.slice(0, 300)}` : ''}`));
        return;
      }
      resolve({
        provider: selectedId,
        command,
        answer: answer || '(No output returned by tutor CLI.)',
      });
    });

    if (useStdin && child.stdin) {
      child.stdin.write(prompt);
      child.stdin.end();
    }
  });
}

function parseCliArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  (async () => {
    try {
      const ctx = resolveRepoContext(args.repo || process.cwd(), {
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        language: args.lang || args.language || '',
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
      });
      const built = buildStudyPrompt({
        repoPath: ctx.repoRoot,
        atlasDir: ctx.atlasDir,
        repoSlug: ctx.repoSlug,
        target: args.target || args._[0] || '',
        language: ctx.language,
        question: typeof args.question === 'string' ? args.question : '',
        skipStale: Boolean(args['skip-stale']),
      });

      if (args.run) {
        const res = await runTutorCli({
          prompt: built.prompt,
          provider: ctx.tutorProvider,
          tutorCommand: ctx.tutorCommand,
          cwd: ctx.repoRoot,
        });
        console.log(JSON.stringify({ ...built, tutor: res }, null, 2));
      } else {
        console.log(JSON.stringify({ ...built, availableTutors: detectAvailableTutors({ tutorCommand: ctx.tutorCommand }) }, null, 2));
      }
    } catch (err) {
      console.error(err.message);
      process.exit(1);
    }
  })();
}
