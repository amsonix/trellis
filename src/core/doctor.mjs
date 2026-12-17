/**
 * Environment and ledger diagnostics.
 *
 * `doctor` must never throw for a broken project: it reports what it found and
 * lets the caller decide the exit code.
 */
import path from 'node:path';
import { loadState } from './store.mjs';
import { STATE_DIR } from './constants.mjs';
import { parseTasks } from './tasks.mjs';
import { listEvidence, readEvidenceEvents } from './evidence.mjs';
import { makeCheck, summarize } from './checks.mjs';
import { isWritable, readText, sha256, statIfExists } from './util.mjs';
import { listTrustedKeys, signatureSummary } from './signing.mjs';

export async function doctor(root) {
  const checks = [];
  const add = (code, severity, message, extra = {}) =>
    checks.push(makeCheck(code, severity, message, { stage: 'maintained', ...extra }));
  let state = null;

  try {
    state = await loadState(root);
    add('STATE_OK', 'pass', `state schema ${state.schemaVersion}, profile ${state.project.profile}`);
  } catch (error) {
    add('STATE_BROKEN', 'fail', error.message);
  }

  if (state) {
    const skillFile = path.join(root, '.agents/skills/trellis/SKILL.md');
    try {
      const skill = await readText(skillFile);
      if (!state.skill?.sha256) {
        add('SKILL_UNTRACKED', 'warn', 'agent skill is present but not tracked; run `trellis skill sync`');
      } else if (sha256(skill) === state.skill.sha256) {
        add('SKILL_OK', 'pass', `skill matches ${state.skill.version}`);
      } else {
        add('SKILL_DRIFT', 'warn', `agent skill differs from the tracked ${state.skill.version} copy; run \`trellis skill sync --force\``);
      }
    } catch (error) {
      if (error.code === 'ENOENT') add('SKILL_MISSING', 'warn', 'no agent skill at .agents/skills/trellis/SKILL.md');
      else add('SKILL_UNREADABLE', 'fail', `cannot read agent skill: ${error.message}`);
    }
    if (state.skill) {
      if (!Array.isArray(state.skill.references) || state.skill.references.length === 0) {
        add('GUIDE_UNTRACKED', 'warn', 'agent skill has no tracked stage guides; run `trellis skill sync --force`');
      } else {
        const missing = [];
        const drifted = [];
        for (const reference of state.skill.references) {
          try {
            const text = await readText(path.join(root, reference.path));
            if (sha256(text) !== reference.sha256) drifted.push(reference.path);
          } catch (error) {
            if (error.code === 'ENOENT') missing.push(reference.path);
            else throw error;
          }
        }
        if (missing.length > 0) {
          add('GUIDE_MISSING', 'warn', `missing skill guide(s): ${missing.join(', ')}; run \`trellis skill sync --force\``, {
            files: missing
          });
        } else if (drifted.length > 0) {
          add('GUIDE_DRIFT', 'warn', `skill guide(s) differ from the tracked ${state.skill.version} copy: ${drifted.join(', ')}; run \`trellis skill sync --force\``, {
            files: drifted
          });
        } else {
          add('GUIDE_OK', 'pass', `${state.skill.references.length} skill guide(s) match ${state.skill.version}`);
        }
      }
      if (!Array.isArray(state.skill.companions) || state.skill.companions.length === 0) {
        add('COMPANION_UNTRACKED', 'warn', 'agent skill has no tracked companion skills; run `trellis skill sync --force`');
      } else {
        const missing = [];
        const drifted = [];
        for (const companion of state.skill.companions) {
          try {
            const text = await readText(path.join(root, companion.path));
            if (sha256(text) !== companion.sha256) drifted.push(companion.path);
          } catch (error) {
            if (error.code === 'ENOENT') missing.push(companion.path);
            else throw error;
          }
        }
        if (missing.length > 0) {
          add('COMPANION_MISSING', 'warn', `missing companion skill(s): ${missing.join(', ')}; run \`trellis skill sync --force\``, {
            files: missing
          });
        } else if (drifted.length > 0) {
          add('COMPANION_DRIFT', 'warn', `companion skill(s) differ from the tracked ${state.skill.version} copy: ${drifted.join(', ')}; run \`trellis skill sync --force\``, {
            files: drifted
          });
        } else {
          add('COMPANION_OK', 'pass', `${state.skill.companions.length} companion skill(s) match ${state.skill.version}`);
        }
      }
    }
  }

  const parsed = await parseTasks(root);
  if (parsed.error) add('TASKS_BROKEN', 'fail', parsed.error.message);
  else add('TASKS_OK', 'pass', `${parsed.tasks.length} task(s) parsed`);

  try {
    const events = await readEvidenceEvents(root);
    add('EVIDENCE_OK', 'pass', `${events.length} evidence event(s)`);
  } catch (error) {
    add('EVIDENCE_BROKEN', 'fail', error.message);
  }

  const leasesFile = path.join(root, STATE_DIR, 'leases.json');
  try {
    const ledger = JSON.parse(await readText(leasesFile));
    if (!Array.isArray(ledger.items)) throw new Error('leases.json has no items array');
    add('LEASES_OK', 'pass', `${ledger.items.length} held lease(s)`);
  } catch (error) {
    if (error.code === 'ENOENT') add('LEASES_OK', 'pass', 'no leases file');
    else add('LEASES_BROKEN', 'fail', error.message);
  }

  const lockFile = path.join(root, '.trellis/.lock');
  try {
    const stat = await statIfExists(lockFile);
    if (stat) {
      const age = Date.now() - stat.mtimeMs;
      add(
        age > 20_000 ? 'LOCK_STALE' : 'LOCK_HELD',
        'warn',
        `lock file present, ${Math.round(age / 1000)}s old`
      );
    }
  } catch (error) {
    add('LOCK_UNREADABLE', 'fail', error.message);
  }

  if (state) {
    try {
      let evidenceItems = [];
      try {
        evidenceItems = await listEvidence(root);
      } catch {
        // EVIDENCE_BROKEN is already reported above; gate signatures still verify.
      }
      const sig = signatureSummary(state, await listTrustedKeys(root), evidenceItems);
      if (sig.invalid.length > 0) {
        add('SIGNATURE_INVALID', 'fail', `signed gate record(s) failed verification: ${sig.invalid.join(', ')}`, {
          gates: sig.invalid
        });
      } else if (sig.untrusted.length > 0) {
        add('SIGNATURE_UNTRUSTED', 'warn', `signed gate record(s) use an untrusted key: ${sig.untrusted.join(', ')}`, {
          gates: sig.untrusted
        });
      } else if (sig.verified > 0) {
        add('SIGNATURE_OK', 'pass', `${sig.verified} signed gate record(s) verified`);
      }
    } catch (error) {
      if (error.code !== 'TRUST_CORRUPT') throw error;
      add('TRUST_CORRUPT', 'fail', `trust keys cannot be read: ${error.message}`);
    }
  }

  if (await isWritable(root)) add('WRITABLE_OK', 'pass', 'project directory is writable');
  else add('WRITABLE_FAIL', 'fail', 'project directory is not writable');

  return { root, checks, summary: summarize(checks) };
}
