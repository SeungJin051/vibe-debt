#!/usr/bin/env node
/**
 * One-command machine-local installer (`vibedebt setup`) that links vibedebt skills
 * (and Antigravity plugin) into installed coding agent global config directories.
 * Never touches team repositories (Zero-footprint).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAvailableTutors } from './study_note.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(__dirname, '..');

function listSkillDirs(pluginRoot) {
  const skillsRoot = path.join(pluginRoot, 'skills');
  if (!fs.existsSync(skillsRoot)) return [];
  return fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith('vibedebt-'))
    .map((d) => ({
      name: d.name,
      src: path.join(skillsRoot, d.name),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function linkOrCopyDir(src, dest, { dryRun = false } = {}) {
  if (fs.existsSync(dest)) {
    try {
      const stat = fs.lstatSync(dest);
      if (stat.isSymbolicLink()) {
        const existingTarget = path.resolve(path.dirname(dest), fs.readlinkSync(dest));
        if (existingTarget === path.resolve(src)) {
          return { action: 'already-linked', dest };
        }
        if (!dryRun) {
          fs.unlinkSync(dest);
        }
      } else {
        // Do not clobber a non-symlink user directory without explicit force
        return { action: 'exists-skipped', dest };
      }
    } catch {
      return { action: 'exists-skipped', dest };
    }
  }

  if (dryRun) {
    return { action: 'would-link', dest };
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.symlinkSync(src, dest, process.platform === 'win32' ? 'junction' : 'dir');
    return { action: 'linked', dest };
  } catch {
    fs.cpSync(src, dest, { recursive: true });
    return { action: 'copied', dest };
  }
}

function buildAgentSpecs(homeDir) {
  return [
    {
      id: 'antigravity',
      label: 'Antigravity (agy)',
      detectDir: path.join(homeDir, '.gemini'),
      mode: 'plugin',
      targetPath: path.join(homeDir, '.gemini', 'config', 'plugins', 'vibedebt'),
    },
    {
      id: 'claude',
      label: 'Claude Code',
      detectDir: path.join(homeDir, '.claude'),
      mode: 'skills',
      targetDir: path.join(homeDir, '.claude', 'skills'),
    },
    {
      id: 'codex',
      label: 'Codex CLI',
      detectDir: path.join(homeDir, '.codex'),
      mode: 'skills',
      targetDir: path.join(homeDir, '.codex', 'skills'),
    },
    {
      id: 'cursor',
      label: 'Cursor',
      detectDir: path.join(homeDir, '.cursor'),
      mode: 'skills',
      targetDir: path.join(homeDir, '.cursor', 'skills'),
    },
  ];
}

export function setupAgents({
  homeDir = os.homedir(),
  pluginRoot = PLUGIN_ROOT,
  agents = [],
  dryRun = false,
} = {}) {
  const skills = listSkillDirs(pluginRoot);
  const specs = buildAgentSpecs(homeDir);
  const requested = new Set(
    (Array.isArray(agents) ? agents : [])
      .map((a) => String(a).trim().toLowerCase())
      .filter(Boolean)
  );

  const selectedSpecs =
    requested.size > 0
      ? specs.filter((s) => requested.has(s.id))
      : specs.filter((s) => fs.existsSync(s.detectDir));

  const results = [];
  for (const spec of selectedSpecs) {
    if (spec.mode === 'plugin') {
      const outcome = linkOrCopyDir(pluginRoot, spec.targetPath, { dryRun });
      results.push({
        agent: spec.id,
        label: spec.label,
        mode: 'plugin',
        installed: [outcome],
      });
    } else {
      const installed = skills.map((skill) => ({
        skill: skill.name,
        ...linkOrCopyDir(skill.src, path.join(spec.targetDir, skill.name), { dryRun }),
      }));
      results.push({
        agent: spec.id,
        label: spec.label,
        mode: 'skills',
        targetDir: spec.targetDir,
        installed,
      });
    }
  }

  return {
    pluginRoot,
    homeDir,
    dryRun,
    skillsCount: skills.length,
    detectedAgents: specs.filter((s) => fs.existsSync(s.detectDir)).map((s) => s.id),
    configured: results,
    availableTutors: detectAvailableTutors(),
  };
}
