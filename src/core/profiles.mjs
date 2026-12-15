import { UsageError } from './errors.mjs';

const PROFILES = {
  generic: {
    id: 'generic',
    title: 'Generic project',
    description: 'Any project; only the core planning artifacts are required.',
    requiredArtifacts: ['PROJECT', 'ARCHITECTURE', 'ROADMAP', 'TASKS', 'VERIFICATION'],
    optionalArtifacts: ['RESEARCH', 'OPERATIONS', 'GLOSSARY', 'INVARIANTS'],
    gates: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']
  },
  'web-app': {
    id: 'web-app',
    title: 'Web application',
    description: 'A user-facing application with deployment and operations concerns.',
    requiredArtifacts: ['PROJECT', 'ARCHITECTURE', 'ROADMAP', 'TASKS', 'VERIFICATION', 'OPERATIONS'],
    optionalArtifacts: ['RESEARCH', 'GLOSSARY', 'INVARIANTS'],
    gates: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']
  },
  library: {
    id: 'library',
    title: 'Library or SDK',
    description: 'A reusable package with an API, compatibility and release concerns.',
    requiredArtifacts: ['PROJECT', 'ARCHITECTURE', 'ROADMAP', 'TASKS', 'VERIFICATION'],
    optionalArtifacts: ['RESEARCH', 'OPERATIONS', 'GLOSSARY', 'INVARIANTS'],
    gates: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']
  },
  cli: {
    id: 'cli',
    title: 'Command-line tool',
    description: 'A developer-facing tool with UX, compatibility and release concerns.',
    requiredArtifacts: ['PROJECT', 'ARCHITECTURE', 'ROADMAP', 'TASKS', 'VERIFICATION'],
    optionalArtifacts: ['RESEARCH', 'OPERATIONS', 'GLOSSARY', 'INVARIANTS'],
    gates: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']
  },
  solo: {
    id: 'solo',
    title: 'Solo agent project',
    description: 'One developer and one agent: scope, plan, integration and release gates only; architecture/research floors are optional.',
    requiredArtifacts: ['PROJECT', 'ROADMAP', 'TASKS', 'VERIFICATION'],
    optionalArtifacts: ['RESEARCH', 'ARCHITECTURE', 'OPERATIONS', 'GLOSSARY', 'INVARIANTS'],
    gates: ['G0', 'G3', 'G6', 'G7']
  }
};

export function getProfile(id) {
  const profile = PROFILES[id];
  if (!profile) {
    throw new UsageError(`unknown profile '${id}' (choose: ${Object.keys(PROFILES).join(', ')})`);
  }
  return profile;
}

export function listProfiles() {
  return Object.values(PROFILES).map(({ id, title, description, requiredArtifacts, optionalArtifacts, gates }) => ({
    id,
    title,
    description,
    requiredArtifacts,
    optionalArtifacts,
    gates
  }));
}
