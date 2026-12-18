import { milestonesFromRoadmap, parseTasks } from './tasks.mjs';
import { readArtifact } from './artifacts.mjs';
import { getSection, splitSections } from './util.mjs';
import { referenceSnapshot, validateSourceRef } from './refs.mjs';
import { listAdrFiles } from './adr.mjs';

const CLOSED = ['done', 'canceled'];

export function sourceMap(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const cache = new Map();
  const resolve = (task, seen = new Set()) => {
    if (!task || seen.has(task.id)) return null;
    if (cache.has(task.id)) return cache.get(task.id);
    seen.add(task.id);
    const own = task.source ?? null;
    const source = own || (task.parent ? resolve(byId.get(task.parent), seen) : null);
    cache.set(task.id, source);
    return source;
  };
  return new Map(tasks.map((task) => [task.id, resolve(task)]));
}

export function projectAcceptanceFromMarkdown(markdown) {
  const section = getSection(splitSections(markdown ?? ''), 'Acceptance');
  const criteria = [];
  const untracked = [];
  const seen = new Set();
  const duplicates = new Set();

  for (const line of String(section?.content ?? '').split(/\r?\n/)) {
    const item = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s*)?|\d+[.)]\s+)(.+?)\s*$/.exec(line);
    if (!item) continue;
    const body = item[1].trim();
    const match = /^(AC-[1-9]\d*):\s*(.+)$/.exec(body);
    if (!match) {
      untracked.push(body);
      continue;
    }
    const [, id, text] = match;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
    criteria.push({ id, text });
  }

  return { criteria, untracked, duplicates: [...duplicates] };
}

export function researchReferencesFromMarkdown(markdown) {
  const sections = splitSections(markdown ?? '');
  const questions = new Set();
  const questionRows = new Set();
  const findings = new Set();
  const duplicateQuestions = new Set();
  const duplicateFindings = new Set();
  const questionSection = getSection(sections, 'Questions');
  const findingsSection = getSection(sections, 'Findings');

  for (const line of String(questionSection?.content ?? '').split(/\r?\n/)) {
    const row = /^\s*\|\s*(Q[1-9]\d*)\s*\|/.exec(line);
    if (!row) continue;
    if (questionRows.has(row[1])) duplicateQuestions.add(row[1]);
    questionRows.add(row[1]);
    questions.add(row[1]);
  }
  for (const line of String(findingsSection?.content ?? '').split(/\r?\n/)) {
    const heading = /^###\s+(F[1-9]\d*)\b(?:.*?\b(Q[1-9]\d*)\b)?/.exec(line);
    if (!heading) continue;
    if (findings.has(heading[1])) duplicateFindings.add(heading[1]);
    findings.add(heading[1]);
    if (heading[2]) questions.add(heading[2]);
  }

  return {
    questions: [...questions],
    findings: [...findings],
    duplicates: [...new Set([...duplicateQuestions, ...duplicateFindings])]
  };
}

export async function adrReferenceIdsFromProject(root) {
  const files = await listAdrFiles(root);
  return new Set(files.map((item) => item.id).filter(Boolean));
}

/**
 * Read the upstream graph once. `plan coverage` and `plan trace` both start
 * from exactly these documents; keeping one loader stops them from drifting
 * on which artifact is read and how a missing one is treated.
 */
export async function readProjectGraph(root) {
  const [project, research, adrs, milestones, parsed] = await Promise.all([
    readArtifact(root, 'PROJECT'),
    readArtifact(root, 'RESEARCH'),
    listAdrFiles(root),
    milestonesFromRoadmap(root),
    parseTasks(root)
  ]);
  return {
    projectMissing: project.missing,
    acceptance: project.missing
      ? { criteria: [], untracked: [], duplicates: [] }
      : projectAcceptanceFromMarkdown(project.text),
    research: research.missing
      ? { questions: [], findings: [], duplicates: [] }
      : researchReferencesFromMarkdown(research.text),
    adrs: adrs.filter((item) => item.id !== null),
    milestones,
    tasks: parsed.tasks ?? []
  };
}

export function coverageFor(tasks, milestones, projectAcceptance = null, researchRefs = null, adrIds = null) {
  const sources = sourceMap(tasks);
  const sourceList = (task) => (sources.get(task.id) ?? '').split(',').filter(Boolean);
  const reports = milestones.map((milestone) => {
    const items = tasks.filter((task) => task.milestone === milestone.id);
    const milestoneLevel = items.filter((task) => sourceList(task).includes(`ROADMAP#${milestone.id}`));
    const criteria = (milestone.criteria ?? []).map((criterion) => {
      const source = `ROADMAP#${milestone.id}/exit-${criterion.index}`;
      const covering = items.filter((task) => sourceList(task).includes(source)).map((task) => task.id);
      return {
        index: criterion.index,
        text: criterion.text,
        checked: criterion.checked,
        tasks: covering,
        covered: milestoneLevel.length > 0 || covering.length > 0
      };
    });
    return {
      id: milestone.id,
      title: milestone.title,
      declared: milestone.declared ?? 'planned',
      tasks: items.length,
      openTasks: items.filter((task) => !CLOSED.includes(task.status)).length,
      milestoneLevel: milestoneLevel.map((task) => task.id),
      criteria,
      uncovered: criteria.filter((criterion) => !criterion.covered).map((criterion) => criterion.index),
      orphans: items.filter((task) => !sources.get(task.id)).map((task) => task.id)
    };
  });
  const acceptance = projectAcceptance ?? { criteria: [], untracked: [], duplicates: [] };
  const acceptanceIds = new Set(acceptance.criteria.map((criterion) => criterion.id));
  const researchQuestionIds = new Set(researchRefs?.questions ?? []);
  const researchFindingIds = new Set(researchRefs?.findings ?? []);
  const acceptanceCoverage = acceptance.criteria.map((criterion) => {
    const reference = `PROJECT#${criterion.id}`;
    const covering = tasks.filter((task) => sourceList(task).includes(reference)).map((task) => task.id);
    return { ...criterion, tasks: covering, covered: covering.length > 0 };
  });
  const snapshot = referenceSnapshot({
    acceptanceIds: [...acceptanceIds],
    researchQuestionIds: [...researchQuestionIds],
    researchFindingIds: [...researchFindingIds],
    adrIds: [...(adrIds ?? [])],
    milestones
  });
  // A family that was not loaded is not judged: the caller may only have read
  // some artifacts. Existing outputs keep the same three families.
  if (!projectAcceptance) snapshot.acceptanceIds = null;
  if (!researchRefs) {
    snapshot.researchQuestionIds = null;
    snapshot.researchFindingIds = null;
  }
  if (!adrIds) snapshot.adrIds = null;
  const invalidRefs = [];
  for (const task of tasks) {
    for (const reference of sourceList(task)) {
      const result = validateSourceRef(reference, snapshot);
      if (!result.valid) invalidRefs.push({ task: task.id, source: reference, reason: result.reason });
    }
  }
  const invalidProjectRefs = invalidRefs.filter((item) => item.source.startsWith('PROJECT#'));
  const invalidResearchRefs = invalidRefs.filter((item) => item.source.startsWith('RESEARCH#'));
  const invalidAdrRefs = invalidRefs.filter((item) => item.source.startsWith('ADR#'));
  const criteria = reports.flatMap((report) => report.criteria);
  return {
    milestones: reports,
    projectAcceptance: {
      criteria: acceptanceCoverage,
      untracked: acceptance.untracked,
      duplicates: acceptance.duplicates,
      invalidRefs: invalidProjectRefs,
      uncovered: acceptanceCoverage.filter((criterion) => !criterion.covered).map((criterion) => criterion.id)
    },
    research: { invalidRefs: invalidResearchRefs, duplicates: researchRefs?.duplicates ?? [] },
    adrs: { invalidRefs: invalidAdrRefs },
    totals: {
      milestones: reports.length,
      criteria: criteria.length,
      covered: criteria.filter((criterion) => criterion.covered).length,
      uncovered: criteria.filter((criterion) => !criterion.covered).length,
      orphanTasks: tasks.filter((task) => !sources.get(task.id)).length,
      projectAcceptance: acceptanceCoverage.length,
      projectAcceptanceCovered: acceptanceCoverage.filter((criterion) => criterion.covered).length,
      projectAcceptanceUncovered: acceptanceCoverage.filter((criterion) => !criterion.covered).length,
      projectAcceptanceUntracked: acceptance.untracked.length,
      invalidProjectRefs: invalidProjectRefs.length,
      duplicateProjectAcceptanceIds: acceptance.duplicates.length,
      invalidResearchRefs: invalidResearchRefs.length,
      duplicateResearchIds: researchRefs?.duplicates?.length ?? 0,
      invalidAdrRefs: invalidAdrRefs.length
    },
    orphans: tasks.filter((task) => !sources.get(task.id)).map((task) => task.id)
  };
}

export async function planCoverage(root) {
  const graph = await readProjectGraph(root);
  return coverageFor(
    graph.tasks,
    graph.milestones,
    graph.projectMissing ? null : graph.acceptance,
    graph.research,
    new Set(graph.adrs.map((item) => item.id))
  );
}
