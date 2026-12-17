/**
 * Native stage guides: short method and review references shipped with the
 * Trellis skill. They are advisory; gate checks remain structural.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, UnavailableError } from './errors.mjs';
import { readText } from './util.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCE_DIR = path.join(PACKAGE_ROOT, 'skills', 'trellis', 'references');
const INSTALL_DIR = '.agents/skills/trellis/references';

const GUIDES = [
  {
    id: 'g0-project', gate: 'G0', stage: 'intake', title: 'G0 Project guide',
    file: 'g0-project.md', artifacts: ['PROJECT'], aliases: ['project']
  },
  {
    id: 'g1-research', gate: 'G1', stage: 'discovery', title: 'G1 Research guide',
    file: 'g1-research.md', artifacts: ['RESEARCH'], aliases: ['research']
  },
  {
    id: 'g2-architecture', gate: 'G2', stage: 'architecture', title: 'G2 Architecture guide',
    file: 'g2-architecture.md', artifacts: ['ARCHITECTURE'], aliases: ['architecture', 'adr', 'glossary', 'invariants']
  },
  {
    id: 'g3-plan', gate: 'G3', stage: 'plan', title: 'G3 Plan guide',
    file: 'g3-plan.md', artifacts: ['ROADMAP', 'TASKS', 'VERIFICATION'], aliases: ['plan', 'planning']
  },
  {
    id: 'g4-ready', gate: 'G4', stage: 'ready', title: 'G4 Ready guide',
    file: 'g4-ready.md', artifacts: [], aliases: ['ready']
  },
  {
    id: 'g5-review', gate: 'G5', stage: 'executing', title: 'G5 Task review guide',
    file: 'g5-review.md', artifacts: [], aliases: ['review', 'task-review']
  },
  {
    id: 'g6-integration', gate: 'G6', stage: 'integrating', title: 'G6 Integration guide',
    file: 'g6-integration.md', artifacts: [], aliases: ['integration']
  },
  {
    id: 'g7-release', gate: 'G7', stage: 'releasing', title: 'G7 Release guide',
    file: 'g7-release.md', artifacts: ['OPERATIONS'], aliases: ['release', 'operations']
  }
];

function publicGuide(guide) {
  return {
    id: guide.id,
    gate: guide.gate,
    stage: guide.stage,
    title: guide.title,
    artifacts: [...guide.artifacts],
    file: guide.file,
    path: `${INSTALL_DIR}/${guide.file}`,
    command: `trellis guide ${guide.gate}`
  };
}

function findGuide(topic) {
  const key = String(topic ?? '').trim().toLowerCase();
  if (!key) return null;
  return GUIDES.find((guide) =>
    guide.id === key ||
    guide.gate.toLowerCase() === key ||
    guide.artifacts.some((artifact) => artifact.toLowerCase() === key) ||
    guide.aliases.some((alias) => alias === key)
  ) ?? null;
}

/** Metadata for every shipped stage guide, in gate order. */
export function listGuides() {
  return GUIDES.map(publicGuide);
}

/** Resolve a topic such as `G1`, `research`, or `RESEARCH` and read its text. */
export async function readGuide(topic) {
  const guide = findGuide(topic);
  if (!guide) {
    throw new UsageError(`unknown guide '${topic}' (choose: ${GUIDES.map((item) => item.gate).join(', ')})`);
  }
  let text;
  try {
    text = await readText(path.join(SOURCE_DIR, guide.file));
  } catch (error) {
    throw new UnavailableError(`guide source ${guide.file} is missing from this Trellis package`, {
      path: path.join(SOURCE_DIR, guide.file)
    });
  }
  return { ...publicGuide(guide), text };
}

/** The guide for a project stage, or null for maintained/unknown stages. */
export function guideForStage(stage) {
  const guide = GUIDES.find((item) => item.stage === stage);
  return guide ? publicGuide(guide) : null;
}
