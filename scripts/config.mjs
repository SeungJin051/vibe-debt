#!/usr/bin/env node
/**
 * Global config manager (~/.vibedebt/config.json).
 * Maps repository roots/remotes to external Atlas directories with zero files
 * ever written inside a team repository.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveRepoSlug, getRemoteOriginUrl, getRepoRoot } from './lib/git.mjs';
import { ATLAS_SUBDIRS, runCli } from './lib/shared.mjs';

let configCache = null;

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
  if (inputPath.startsWith('~/')) return path.join(os.homedir(), inputPath.slice(2));
  return inputPath;
}

export function isSubPath(parentDir, childDir) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(childDir));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function normalizeLanguage(lang, fallback = 'en') {
  if (!lang || typeof lang !== 'string') return fallback;
  return lang.trim().toLowerCase().slice(0, 2) === 'ko' ? 'ko' : 'en';
}

export function normalizeEditorScheme(scheme, fallback = 'vscode') {
  if (!scheme || typeof scheme !== 'string') return fallback;
  return scheme.trim().toLowerCase().replace(/[^a-z0-9+.-]/g, '') || fallback;
}

export function loadConfig() {
  const configPath = getConfigPath();
  let stat = null;
  try {
    stat = fs.statSync(configPath);
  } catch {
    configCache = null;
    return { version: 1, defaultAtlasDir: getDefaultAtlasDir(), defaultLanguage: 'en', editorScheme: 'vscode', repos: {} };
  }

  if (configCache && configCache.path === configPath && configCache.mtimeMs === stat.mtimeMs && configCache.size === stat.size) {
    return structuredClone(configCache.data);
  }

  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const parsed = {
    version: raw.version ?? 1,
    defaultAtlasDir: raw.defaultAtlasDir ?? getDefaultAtlasDir(),
    defaultLanguage: normalizeLanguage(raw.defaultLanguage, 'en'),
    editorScheme: normalizeEditorScheme(raw.editorScheme, 'vscode'),
    repos: raw.repos ?? {},
  };
  configCache = { path: configPath, mtimeMs: stat.mtimeMs, size: stat.size, data: parsed };
  return structuredClone(parsed);
}

export function saveConfig(config) {
  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, configPath);
  configCache = null;
  return configPath;
}

export function initRepoConfig({
  repoPath = process.cwd(),
  atlasDir = '',
  slug = '',
  language = '',
  editorScheme = '',
  allowInsideRepo = false,
} = {}) {
  const resolvedInput = path.resolve(expandHome(repoPath));
  const repoRoot = getRepoRoot(resolvedInput) ?? resolvedInput;
  const remoteUrl = slug ? '' : getRemoteOriginUrl(repoRoot);
  const config = loadConfig();
  const resolvedAtlas = path.resolve(expandHome(atlasDir || config.defaultAtlasDir || getDefaultAtlasDir()));

  if (!allowInsideRepo && isSubPath(repoRoot, resolvedAtlas)) {
    throw new Error(
      `Zero-footprint guard: Atlas directory (${resolvedAtlas}) must live outside the repository (${repoRoot}). Pass --allow-inside-repo to override.`
    );
  }

  const repoSlug = slug || deriveRepoSlug(repoRoot, remoteUrl);
  const resolvedLang = normalizeLanguage(language || config.defaultLanguage, 'en');
  const resolvedEditor = normalizeEditorScheme(editorScheme || config.editorScheme, 'vscode');

  config.repos[repoRoot] = {
    slug: repoSlug,
    atlasDir: resolvedAtlas,
    language: resolvedLang,
    editorScheme: resolvedEditor,
    remoteUrl,
    updatedAt: new Date().toISOString(),
  };

  const configPath = saveConfig(config);
  const repoAtlasDir = path.join(resolvedAtlas, 'repos', repoSlug);
  for (const sub of ATLAS_SUBDIRS) fs.mkdirSync(path.join(repoAtlasDir, sub), { recursive: true });
  fs.mkdirSync(path.join(resolvedAtlas, 'concepts'), { recursive: true });

  return { configPath, repoRoot, repoSlug, language: resolvedLang, editorScheme: resolvedEditor, atlasDir: resolvedAtlas, repoAtlasDir };
}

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

  const language = normalizeLanguage(overrides.language || entry?.language || config.defaultLanguage, 'en');
  const editorScheme = normalizeEditorScheme(overrides.editorScheme || entry?.editorScheme || config.editorScheme, 'vscode');
  const repoAtlasDir = path.join(atlasDir, 'repos', repoSlug);
  const configured = Boolean(entry) || fs.existsSync(repoAtlasDir);

  return {
    configured,
    repoRoot,
    repoSlug,
    language,
    editorScheme,
    atlasDir,
    repoAtlasDir,
    conceptsDir: path.join(atlasDir, 'concepts'),
  };
}

runCli(import.meta.url, (args) => {
  const subcommand = args._[0] || 'resolve';
  if (subcommand === 'init') {
    return initRepoConfig({
      repoPath: args.repo || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      slug: args.slug || '',
      language: args.lang || args.language || '',
      allowInsideRepo: Boolean(args['allow-inside-repo']),
    });
  }
  if (subcommand === 'resolve') {
    return resolveRepoContext(args.repo || process.cwd(), {
      atlasDir: args.atlas || args.vault,
      repoSlug: args.slug,
      language: args.lang || args.language,
    });
  }
  throw new Error(`Unknown subcommand: ${subcommand}. Use "init" or "resolve".`);
});
