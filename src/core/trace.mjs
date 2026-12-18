/**
 * Read-only traversal of the upstream chain:
 *
 *   PROJECT acceptance -> RESEARCH question/finding -> ADR
 *     -> ROADMAP exit -> Task -> Evidence -> G5/G6/G7
 *
 * Every edge is a reference an artifact or task row already declares. This
 * module never writes: it reports which nodes are reachable, which references
 * dangle, and where the chain breaks, so a reader does not have to stitch five
 * documents by hand. It proves references exist, not that a task semantically
 * implements an acceptance item; that stays with review and evidence.
 */
import path from 'node:path';
import { readArtifact } from './artifacts.mjs';
import { projectAcceptanceFromMarkdown, researchReferencesFromMarkdown } from './coverage.mjs';
import { milestonesFromRoadmap, parseTasks } from './tasks.mjs';
import { listEvidence } from './evidence.mjs';
import { META_DIR } from './constants.mjs';
import { listDirStrict } from './util.mjs';
import { UnavailableError } from './errors.mjs';

const MAX_LIST = 10;
const MAX_BREAKS = 100;

function refsOf(source) {
  return String(source ?? '').split(',').map((part) => part.trim()).filter(Boolean);
}

function bounded(values) {
  const list = [...values];
  return { items: list.slice(0, MAX_LIST), total: list.length, truncated: list.length > MAX_LIST };
}

async function adrFiles(root) {
  const dir = path.join(root, META_DIR, 'docs/adr');
  const names = await listDirStrict(dir);
  return names
    .filter((name) => /^\d{4}-.+\.md$/.test(name))
    .map((name) => ({ id: name.slice(0, 4), path: `${META_DIR}/docs/adr/${name}` }));
}

export async function planTrace(root) {
  const [project, research, milestones, tasksParsed, evidence, adrs] = await Promise.all([
    readArtifact(root, 'PROJECT'),
    readArtifact(root, 'RESEARCH'),
    milestonesFromRoadmap(root),
    parseTasks(root),
    listEvidence(root),
    adrFiles(root)
  ]);
  const tasks = tasksParsed.tasks ?? [];
  if (project.missing) {
    throw new UnavailableError(`no PROJECT.md under ${root}/${META_DIR}; pass a Trellis project directory`, {
      path: `${root}/${META_DIR}/PROJECT.md`
    });
  }
  const parentById = new Map(tasks.map((task) => [task.id, task]));
  const sourceOf = (task) => task.source || (task.parent ? sourceOf(parentById.get(task.parent) ?? {}) : null);
  const rows = tasks.map((task) => ({ task, refs: refsOf(sourceOf(task)) }));

  const acceptanceParsed = projectAcceptanceFromMarkdown(project.missing ? '' : project.text);
  const researchParsed = research.missing
    ? { questions: [], findings: [] }
    : researchReferencesFromMarkdown(research.text);
  const acceptanceIds = new Set(acceptanceParsed.criteria.map((item) => item.id));
  const researchIds = new Set([...researchParsed.questions, ...researchParsed.findings]);
  const adrIds = new Set(adrs.map((item) => item.id));
  const milestoneById = new Map(milestones.map((item) => [item.id, item]));

  const tasksWith = (predicate) => rows.filter((row) => row.refs.some(predicate)).map((row) => row.task.id);
  const hasRoadmapRef = (refs) => refs.some((ref) => ref.startsWith('ROADMAP#'));

  const breaks = [];
  let breaksTotal = 0;
  const severityTotals = { fail: 0, warn: 0, info: 0 };
  const pushBreak = (code, severity, message, extra = {}) => {
    breaksTotal += 1;
    severityTotals[severity] += 1;
    if (breaks.length < MAX_BREAKS) breaks.push({ code, severity, message, ...extra });
  };

  for (const { task, refs } of rows) {
    if (refs.length === 0) {
      pushBreak('TASK_ORPHAN', 'warn', `${task.id} has no Source reference`, { task: task.id });
    }
    for (const ref of refs) {
      const [prefix, value = ''] = ref.split('#');
      let valid = true;
      if (prefix === 'PROJECT') valid = acceptanceIds.has(value);
      else if (prefix === 'RESEARCH') valid = researchIds.has(value);
      else if (prefix === 'ADR') valid = adrIds.has(value);
      else if (prefix === 'ROADMAP') {
        const [milestoneId, criterion] = value.split('/');
        const milestone = milestoneById.get(milestoneId);
        if (!milestone) valid = false;
        else if (criterion) {
          const exit = /^exit-(\d+)$/.exec(criterion);
          valid = Boolean(exit) && Number(exit[1]) >= 1 && Number(exit[1]) <= milestone.criteria.length;
        }
      }
      if (!valid) {
        pushBreak('TASK_SOURCE_DANGLING', 'fail', `${task.id} cites ${ref}, which names no node`, {
          task: task.id,
          source: ref
        });
      }
    }
  }

  const acceptance = acceptanceParsed.criteria.map((criterion) => {
    const covering = tasksWith((ref) => ref === `PROJECT#${criterion.id}`);
    const refs = rows.filter((row) => covering.includes(row.task.id)).flatMap((row) => row.refs);
    const researchRefs = [...new Set(refs.filter((ref) => /^RESEARCH#[FQ]\d+$/.test(ref)).map((ref) => ref.slice('RESEARCH#'.length)))];
    const adrRefs = [...new Set(refs.filter((ref) => /^ADR#\d{4}$/.test(ref)).map((ref) => ref.slice('ADR#'.length)))];
    const roadmapRefs = [...new Set(refs.filter((ref) => ref.startsWith('ROADMAP#')).map((ref) => ref.slice('ROADMAP#'.length)))];
    const evidenceFor = evidence.filter((item) => covering.includes(item.taskId));
    const active = evidenceFor.filter((item) => !item.retracted);
    const entry = {
      id: criterion.id,
      text: criterion.text,
      tasks: bounded(covering),
      research: bounded(researchRefs),
      adrs: bounded(adrRefs),
      roadmap: bounded(roadmapRefs),
      evidence: {
        total: active.length,
        passing: active.filter((item) => item.verdict === 'pass').length,
        failing: active.filter((item) => item.verdict === 'fail').length
      },
      covered: covering.length > 0,
      inPlan: roadmapRefs.length > 0
    };
    if (!entry.covered) {
      pushBreak('PROJECT_AC_UNCOVERED', 'fail', `${criterion.id} has no task Source`, { acceptance: criterion.id });
    } else if (!entry.inPlan) {
      pushBreak('PROJECT_AC_NO_PLAN', 'warn', `${criterion.id} reaches no ROADMAP exit through its tasks`, {
        acceptance: criterion.id,
        tasks: covering
      });
    }
    return entry;
  });

  const researchNode = (id, kind) => {
    const covering = tasksWith((ref) => ref === `RESEARCH#${id}`);
    if (covering.length === 0) {
      pushBreak('RESEARCH_UNCITED', 'warn', `${id} is a G1 ${kind} that no task cites`, { research: id });
    }
    return { id, kind, tasks: bounded(covering) };
  };
  const researchNodes = [
    ...researchParsed.questions.map((id) => researchNode(id, 'question')),
    ...researchParsed.findings.map((id) => researchNode(id, 'finding'))
  ];

  const adrNodes = adrs.map((adr) => {
    const covering = tasksWith((ref) => ref === `ADR#${adr.id}`);
    if (covering.length === 0) {
      pushBreak('ADR_UNCITED', 'info', `ADR ${adr.id} is not cited by any task`, { adr: adr.id });
    }
    return { id: adr.id, path: adr.path, tasks: bounded(covering) };
  });

  let exitCount = 0;
  let exitsWithProject = 0;
  const roadmap = milestones.map((milestone) => {
    const milestoneLevel = tasksWith((ref) => ref === `ROADMAP#${milestone.id}`);
    const criteria = milestone.criteria.map((criterion) => {
      exitCount += 1;
      const exact = tasksWith((ref) => ref === `ROADMAP#${milestone.id}/exit-${criterion.index}`);
      const covering = [...new Set([...exact, ...milestoneLevel])];
      const projectLinks = [
        ...new Set(
          rows
            .filter((row) => covering.includes(row.task.id))
            .flatMap((row) => row.refs.filter((ref) => /^PROJECT#AC-\d+$/.test(ref)).map((ref) => ref.slice('PROJECT#'.length)))
        )
      ];
      if (projectLinks.length > 0) exitsWithProject += 1;
      else if (covering.length > 0) {
        pushBreak('ROADMAP_EXIT_NO_PROJECT', 'warn', `${milestone.id}/exit-${criterion.index} has tasks but no PROJECT link`, {
          milestone: milestone.id,
          exit: criterion.index,
          tasks: covering
        });
      }
      return {
        index: criterion.index,
        text: criterion.text,
        checked: criterion.checked,
        tasks: bounded(covering),
        projectLinks: bounded(projectLinks)
      };
    });
    return { id: milestone.id, title: milestone.title, declared: milestone.declared, milestoneLevel: bounded(milestoneLevel), criteria };
  });

  if (acceptanceParsed.untracked.length > 0) {
    pushBreak('PROJECT_AC_UNTRACKED', 'info', `${acceptanceParsed.untracked.length} PROJECT acceptance item(s) have no AC-N id`, {
      count: acceptanceParsed.untracked.length
    });
  }

  const byStatus = {};
  for (const task of tasks) byStatus[task.status] = (byStatus[task.status] ?? 0) + 1;
  return {
    project: {
      acceptance,
      untracked: acceptanceParsed.untracked.length
    },
    research: { nodes: researchNodes },
    adrs: { nodes: adrNodes },
    roadmap: { milestones: roadmap },
    tasks: {
      total: tasks.length,
      byStatus,
      orphan: rows.filter((row) => row.refs.length === 0).length
    },
    breaks,
    breaksTotal,
    breaksTruncated: breaksTotal > breaks.length,
    summary: {
      acceptance: {
        total: acceptance.length,
        linked: acceptance.filter((item) => item.covered).length,
        inPlan: acceptance.filter((item) => item.inPlan).length,
        untracked: acceptanceParsed.untracked.length
      },
      research: { total: researchNodes.length, cited: researchNodes.filter((item) => item.tasks.total > 0).length },
      adrs: { total: adrNodes.length, cited: adrNodes.filter((item) => item.tasks.total > 0).length },
      roadmap: { milestones: milestones.length, exits: exitCount, withProject: exitsWithProject },
      tasks: { total: tasks.length, withSource: tasks.length - rows.filter((row) => row.refs.length === 0).length },
      breaks: {
        fail: severityTotals.fail,
        warn: severityTotals.warn,
        info: severityTotals.info,
        total: breaksTotal,
        shown: breaks.length
      }
    }
  };
}
