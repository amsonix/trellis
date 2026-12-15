import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { runCli } from './cli-inproc.mjs';

// In-process CLI coverage. See test/cli-inproc.mjs for why.
test('the CLI answers its read surfaces in process', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-inproc-'));
  try {
    await initProject({ dir, name: 'inproc', profile: 'generic' });
    const failures = [];
    const step = async (args, expected = 0) => {
      const result = await runCli([...args, '--dir', dir]);
      if (result.code !== expected) {
        failures.push(`${args.join(' ')} -> ${result.code} (wanted ${expected}): ${result.stderr.split('\n')[0]}`);
      }
      return result;
    };

    for (const args of [
      [], ['--help'], ['--version'], ['help'], ['help', 'task'],
      ['status'], ['status', '--panel'], ['next'], ['brief'], ['report'], ['check'], ['doctor'],
      ['task', 'list'], ['task', 'show', 'T-001'], ['task', 'show', 'T-001', '--context'],
      ['record', 'list'], ['evidence', 'list'], ['doc', 'list'], ['doc', 'show', 'PROJECT'],
      ['doc', 'check', 'PROJECT'], ['adr', 'list'], ['milestone', 'list'], ['milestone', 'status', 'M0'],
      ['plan', 'coverage'], ['profile', 'list'], ['board', 'stats'], ['search', 'zzz'], ['lease', 'status'],
      ['compact', '--dry-run'], ['export', '--a2a']
    ]) await step(args);
    await step(['verify', 'T-001'], 3);

    for (const args of [
      ['status', '--force'], ['task', 'list', '--zzz'], ['search'], ['gate', 'G0', '--approve'],
      ['doc', 'show'], ['record', 'show'], ['milestone', 'status'], ['adr', 'status'],
      ['evidence', 'retract'], ['task', 'claim'], ['a2a', 'bogus']
    ]) await step(args, 2);

    await step(['scope', 'suggest', '--task', 'T-001'], 4);

    assert.deepEqual(failures, [], `in-process CLI mismatches:\n${failures.join('\n')}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the CLI mutates a project in process: gates, tasks, records, evidence', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-inproc-'));
  try {
    await initProject({ dir, name: 'inproc', profile: 'generic' });
    const failures = [];
    const step = async (args, expected = 0) => {
      const result = await runCli([...args, '--dir', dir]);
      if (result.code !== expected) {
        failures.push(`${args.join(' ')} -> ${result.code} (wanted ${expected}): ${result.stderr.split('\n')[0]}`);
      }
      return result;
    };

    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await step(['gate', gate, '--approve', '--by', by]);

    await step(['task', 'claim', 'T-001', '--by', 'executor:w1']);
    await step(['evidence', 'add', '--task', 'T-001', '--kind', 'test', '--uri', 'manual',
      '--verdict', 'pass', '--by', 'executor:w1']);
    await step(['task', 'finish', 'T-001', '--run', 'true', '--disposition', 'clear', '--by', 'executor:w1']);

    await step(['task', 'add', '--title', 'Second', '--scope', 'bench/second', '--acceptance', 'a',
      '--verification', 'true', '--by', 'coordinator:kim']);
    await step(['task', 'edit', 'T-002', '--title', 'Second revised', '--by', 'coordinator:kim']);
    await step(['task', 'claim', 'T-002', '--by', 'executor:w1']);
    await step(['task', 'ask', 'T-002', '--question', 'which way?', '--by', 'executor:w1']);
    await step(['task', 'answer', 'R-001', '--decision', 'that way', '--follow-up', 'none', '--by', 'human:alice']);
    await step(['record', 'add', '--kind', 'gap', '--text', 'gap here', '--from', 'T-002', '--by', 'executor:w1']);
    await step(['record', 'show', 'R-002']);
    await step(['record', 'resolve', 'R-002', '--resolution', 'ok', '--follow-up', 'none', '--by', 'human:alice']);
    await step(['task', 'cancel', 'T-002', '--by', 'human:alice', '--reason', 'not needed']);

    await step(['adr', 'new', '--title', 'Use a queue', '--by', 'architect:ann']);
    await step(['adr', 'new', '--title', 'Use a log', '--by', 'architect:ann']);
    await step(['adr', 'status', '0002']);
    await step(['adr', 'accept', '0002', '--by', 'human:alice']);
    await step(['adr', 'reject', '0003', '--by', 'human:alice']);
    await step(['doc', 'scaffold', 'GLOSSARY', '--by', 'architect:ann'], 3);

    await step(['board', 'strip', '--column', 'Priority', '--dry-run']);
    await step(['compact', '--dry-run']);
    await step(['reindex']);
    await step(['skill', 'sync', '--force']);

    assert.deepEqual(failures, [], `in-process CLI mismatches:\n${failures.join('\n')}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
