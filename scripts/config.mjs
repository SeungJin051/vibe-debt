#!/usr/bin/env node
/**
 * Global config manager (~/.vibedebt/config.json).
 * Maps repository roots/remotes to external Atlas directories with zero files
 * ever written inside a team repository.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveRepoSlug, getRemoteOriginUrl, getRepoRoot } from './lib/git.mjs';

export function getVibedebtHome() {
  return process.env.VIBEDEBT_HOME
    ? path.resolve(process.env.VIBEDEBT_HOME)
    : path.join(os.homedir(), '.vibedebt');
}

export function getConfigPath() {
  return path.join(getVibedebtHome(), 'config.json');
}

export function getDefaultAtlasDir() {
  return path.join(getVibedebtHome(), 'atlas');
}

export function expandHome(inputPath) {
  if (!inputPath) return inputPath;
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function isSubPath(parentDir, childDir) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(childDir));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function normalizeLanguage(lang, fallback = 'en') {
  if (!lang || typeof lang !== 'string') return fallback;
  const code = lang.trim().toLowerCase().slice(0, 2);
  return code === 'ko' ? 'ko' : 'en';
}

export function normalizeEditorScheme(scheme, fallback = 'vscode') {
  if (!scheme || typeof scheme !== 'string') return fallback;
  const cleaned = scheme.trim().toLowerCase().replace(/[^a-z0-9+.-]/g, '');
  return cleaned || fallback;
}

export function normalizeTutorProvider(provider, fallback = 'auto') {
  if (!provider || typeof provider !== 'string') return fallback;
  const cleaned = provider.trim().toLowerCase();
  const allowed = new Set(['auto', 'claude', 'codex', 'gemini', 'custom']);
  return allowed.has(cleaned) ? cleaned : fallback;
}

export function loadConfig() {
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) {
    return {
      version: 1,
      defaultAtlasDir: getDefaultAtlasDir(),
      defaultLanguage: 'en',
      editorScheme: 'vscode',
      tutorProvider: 'auto',
      tutorCommand: '',
      repos: {},
    };
  }
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  return {
    version: raw.version ?? 1,
    defaultAtlasDir: raw.defaultAtlasDir ?? getDefaultAtlasDir(),
    defaultLanguage: normalizeLanguage(raw.defaultLanguage, 'en'),
    editorScheme: normalizeEditorScheme(raw.editorScheme, 'vscode'),
    tutorProvider: normalizeTutorProvider(raw.tutorProvider, 'auto'),
    tutorCommand: typeof raw.tutorCommand === 'string' ? raw.tutorCommand : '',
    repos: raw.repos ?? {},
  };
}

export function saveConfig(config) {
  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  return configPath;
}

/**
 * Register a repository in ~/.vibedebt/config.json and ensure external Atlas folders exist.
 */
export function initRepoConfig({
  repoPath = process.cwd(),
  atlasDir = '',
  slug = '',
  language = '',
  editorScheme = '',
  tutorProvider = '',
  tutorCommand = '',
  allowInsideRepo = false,
} = {}) {
  const resolvedInput = path.resolve(expandHome(repoPath));
  const repoRoot = getRepoRoot(resolvedInput) ?? resolvedInput;
  const remoteUrl = slug ? '' : getRemoteOriginUrl(repoRoot);
  const config = loadConfig();

  const resolvedAtlas = path.resolve(
    expandHome(atlasDir || config.defaultAtlasDir || getDefaultAtlasDir())
  );

  if (!allowInsideRepo && isSubPath(repoRoot, resolvedAtlas)) {
    throw new Error(
      `Zero-footprint guard: Atlas directory (${resolvedAtlas}) must live outside the repository (${repoRoot}). Pass --allow-inside-repo to override.`
    );
  }

  const repoSlug = slug || deriveRepoSlug(repoRoot, remoteUrl);
  const resolvedLang = normalizeLanguage(language || config.defaultLanguage, 'en');
  const resolvedEditor = normalizeEditorScheme(editorScheme || config.editorScheme, 'vscode');
  const resolvedTutor = normalizeTutorProvider(tutorProvider || config.tutorProvider, 'auto');
  const resolvedTutorCmd =
    typeof tutorCommand === 'string' && tutorCommand.trim()
      ? tutorCommand.trim()
      : config.tutorCommand || '';

  config.repos[repoRoot] = {
    slug: repoSlug,
    atlasDir: resolvedAtlas,
    language: resolvedLang,
    editorScheme: resolvedEditor,
    tutorProvider: resolvedTutor,
    ...(resolvedTutorCmd ? { tutorCommand: resolvedTutorCmd } : {}),
    remoteUrl,
    updatedAt: new Date().toISOString(),
  };

  const configPath = saveConfig(config);

  const repoAtlasDir = path.join(resolvedAtlas, 'repos', repoSlug);
  fs.mkdirSync(path.join(repoAtlasDir, 'flows'), { recursive: true });
  fs.mkdirSync(path.join(repoAtlasDir, 'modules'), { recursive: true });
  fs.mkdirSync(path.join(repoAtlasDir, 'infra'), { recursive: true });
  fs.mkdirSync(path.join(repoAtlasDir, 'schemas'), { recursive: true });
  fs.mkdirSync(path.join(repoAtlasDir, 'pipelines'), { recursive: true });
  fs.mkdirSync(path.join(resolvedAtlas, 'concepts'), { recursive: true });

  return {
    configPath,
    repoRoot,
    repoSlug,
    language: resolvedLang,
    editorScheme: resolvedEditor,
    tutorProvider: resolvedTutor,
    tutorCommand: resolvedTutorCmd,
    atlasDir: resolvedAtlas,
    repoAtlasDir,
  };
}

/**
 * Resolve the external Atlas configuration for any directory inside a repository.
 */
export function resolveRepoContext(cwd = process.cwd(), overrides = {}) {
  const resolvedCwd = path.resolve(expandHome(cwd));
  const repoRoot = getRepoRoot(resolvedCwd) ?? resolvedCwd;
  const config = loadConfig();
  const entry = config.repos[repoRoot];

  const atlasDir = overrides.atlasDir
    ? path.resolve(expandHome(overrides.atlasDir))
    : entry?.atlasDir || config.defaultAtlasDir || getDefaultAtlasDir();

  const repoSlug =
    overrides.repoSlug ||
    entry?.slug ||
    deriveRepoSlug(repoRoot, entry?.remoteUrl || getRemoteOriginUrl(repoRoot));

  const language = normalizeLanguage(
    overrides.language || entry?.language || config.defaultLanguage,
    'en'
  );

  const editorScheme = normalizeEditorScheme(
    overrides.editorScheme || entry?.editorScheme || config.editorScheme,
    'vscode'
  );

  const tutorProvider = normalizeTutorProvider(
    overrides.tutorProvider || entry?.tutorProvider || config.tutorProvider,
    'auto'
  );

  const tutorCommand =
    (typeof overrides.tutorCommand === 'string' && overrides.tutorCommand.trim()) ||
    entry?.tutorCommand ||
    config.tutorCommand ||
    '';

  const repoAtlasDir = path.join(atlasDir, 'repos', repoSlug);
  const configured = Boolean(entry) || fs.existsSync(repoAtlasDir);

  return {
    configured,
    repoRoot,
    repoSlug,
    language,
    editorScheme,
    tutorProvider,
    tutorCommand,
    atlasDir,
    repoAtlasDir,
    conceptsDir: path.join(atlasDir, 'concepts'),
  };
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
  const subcommand = args._[0] || 'resolve';

  try {
    if (subcommand === 'init') {
      const result = initRepoConfig({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        slug: args.slug || '',
        language: args.lang || args.language || '',
        allowInsideRepo: Boolean(args['allow-inside-repo']),
      });
      console.log(JSON.stringify(result, null, 2));
    } else if (subcommand === 'resolve') {
      const result = resolveRepoContext(args.repo || process.cwd(), {
        atlasDir: args.atlas || args.vault,
        repoSlug: args.slug,
        language: args.lang || args.language,
      });
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.error(`Unknown subcommand: ${subcommand}. Use "init" or "resolve".`);
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
