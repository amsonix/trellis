#!/usr/bin/env node
/**
 * 03-contract-consistency — reproducible extraction of the four contract surfaces.
 *
 * Reads (never writes) SPEC.md, README.md, src/cli.mjs, src/mcp/server.mjs,
 * skills/trellis/SKILL.md and prints the diffs:
 *
 *   [A] CLI dispatch          -> the real command/subcommand tree
 *   [B] CLI HELP + SUBCOMMANDS-> what the CLI claims
 *   [C] MCP tools             -> declared tools, and every `trellis_*` name that a
 *                                description points at but does not declare
 *   [D] SPEC/README backticks -> `trellis ...` / `task ...` commands vs [A]
 *   [E] SKILL.md operations   -> taught commands vs [A]
 *
 * Usage: node .scratch/quality-assessment/research/extract-contract.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8').split('\n');

const cli = read('src/cli.mjs');
const mcp = read('src/mcp/server.mjs');
const spec = read('SPEC.md');
const readme = read('README.md');
const skill = read('skills/trellis/SKILL.md');

const norm = (s) => s.replace(/[`'"]/g, '').replace(/\s+/g, ' ').trim();
const sortSet = (s) => [...s].sort();

// ---------------------------------------------------------------- [A] dispatch
// The dispatch is a chain of `if (command === 'x')` blocks. Walk the body and
// track brace depth so a subcommand belongs to the command block that holds it.
function dispatchTree(lines) {
  const start = lines.findIndex((l) => /^async function dispatch\(/.test(l));
  if (start < 0) throw new Error('dispatch() not found');
  const tree = new Map(); // command -> { line, subs: Map(sub -> line) }
  let depth = 0;
  let current = null;
  let commandDepth = null;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    const opens = (line.match(/\{/g) ?? []).length;
    const closes = (line.match(/\}/g) ?? []).length;
    const top = line.match(/^ {2}if \(command === '([a-z0-9]+)'\)/);
    if (top) {
      current = { line: i + 1, subs: new Map() };
      tree.set(top[1], current);
      commandDepth = depth + 1;
    } else if (/^ {2}if \(options\.version \|\| command === 'version'\)/.test(line)) {
      current = { line: i + 1, subs: new Map() };
      tree.set('version', current);
    } else if (current) {
      for (const m of line.matchAll(/subcommand (?:===|!==) '([a-z0-9-]+)'/g)) {
        if (!current.subs.has(m[1])) current.subs.set(m[1], i + 1);
      }
    }
    depth += opens - closes;
    if (current && commandDepth !== null && depth < commandDepth) {
      current = null;
      commandDepth = null;
    }
  }
  return tree;
}

const real = dispatchTree(cli);
const realCommands = sortSet(real.keys());

// ------------------------------------------------------ [B] HELP + SUBCOMMANDS
function objectKeys(lines, headRegex) {
  const start = lines.findIndex((l) => headRegex.test(l));
  if (start < 0) throw new Error(`object head ${headRegex} not found`);
  const keys = new Map();
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\};/.test(lines[i])) break;
    const m = lines[i].match(/^ {2}'?([a-z0-9:]+)'?:\s*\[/);
    if (m) {
      const list = keys.get(m[1]) ?? [];
      list.push(i + 1);
      keys.set(m[1], list); // duplicates keep every line so we can report them
    }
  }
  return keys;
}

const helpKeys = objectKeys(cli, /^const HELP = \{/);
const subKeys = objectKeys(cli, /^const SUBCOMMANDS = \{/);

function helpTree(keys) {
  const tree = new Map();
  for (const [key, ls] of keys) {
    const [cmd, sub] = key.split(':');
    if (!tree.has(cmd)) tree.set(cmd, new Map());
    if (sub) tree.get(cmd).set(sub, ls[0]);
  }
  return tree;
}
const claimed = helpTree(helpKeys);
const declaredSubs = new Map();
for (const [cmd, ls] of subKeys) {
  declaredSubs.set(cmd, ls[0]);
}

function parseSubList(line) {
  // SUBCOMMANDS entries are single-line array literals of quoted names.
  const m = line.match(/\[(.*)\]/);
  if (!m) return [];
  return [...m[1].matchAll(/'([a-z0-9-]+)'/g)].map((x) => x[1]);
}
const subcommandTable = new Map();
for (const [cmd, ls] of subKeys) {
  subcommandTable.set(cmd, parseSubList(cli[ls[0] - 1]));
}

const out = [];
const say = (...a) => out.push(a.join(''));

say('# A/B — CLI: implementation vs HELP vs SUBCOMMANDS');
say('');
say(`real commands (dispatch): ${realCommands.length}`);
say(realCommands.join(' '));
say('');
const helpOnly = sortSet([...claimed.keys()].filter((c) => !real.has(c)));
const realOnly = sortSet(realCommands.filter((c) => !claimed.has(c)));
say(`commands in HELP with no dispatch block : ${helpOnly.join(', ') || '(none)'}`);
say(`commands with a dispatch block but no HELP entry: ${realOnly.join(', ') || '(none)'}`);
say('');

say('## per-command subcommand sets');
say('');
const subDiff = [];
for (const cmd of realCommands) {
  const impl = new Map();
  for (const [sub, line] of real.get(cmd).subs) impl.set(sub, line);
  const declared = subcommandTable.get(cmd) ?? null;
  const helpSubs = claimed.get(cmd) ?? new Map();
  if (impl.size === 0 && declared === null) continue;
  const implSet = sortSet(impl.keys());
  const declSet = declared ? sortSet(declared) : null;
  const helpSet = sortSet(helpSubs.keys());
  const implNoDecl = declSet ? implSet.filter((s) => !declSet.includes(s)) : implSet;
  const declNoImpl = declSet ? declSet.filter((s) => !implSet.includes(s)) : [];
  const implNoHelp = implSet.filter((s) => !helpSubs.has(s));
  const helpNoImpl = helpSet.filter((s) => !implSet.includes(s));
  if (!implNoDecl.length && !declNoImpl.length && !implNoHelp.length && !helpNoImpl.length) continue;
  say(`### ${cmd}`);
  say(`  dispatch  : ${implSet.join('|') || '(none)'}`);
  if (declSet) say(`  SUBCOMMANDS: ${declSet.join('|')}`);
  else say('  SUBCOMMANDS: (no entry)');
  say(`  HELP      : ${helpSet.join('|') || '(none)'}`);
  if (implNoDecl.length) say(`  - implemented but missing from SUBCOMMANDS: ${implNoDecl.map((s) => `${s}@${impl.get(s)}`).join(', ')}`);
  if (declNoImpl.length) say(`  - in SUBCOMMANDS with no handler        : ${declNoImpl.join(', ')}`);
  if (implNoHelp.length) say(`  - implemented but no HELP entry          : ${implNoHelp.map((s) => `${s}@${impl.get(s)}`).join(', ')}`);
  if (helpNoImpl.length) say(`  - HELP entry with no handler             : ${helpNoImpl.map((s) => `${s}@${helpSubs.get(s)}`).join(', ')}`);
  say('');
  subDiff.push(cmd);
}

say('## duplicate HELP keys (later literal silently wins)');
let dup = 0;
for (const [key, ls] of helpKeys) {
  if (ls.length > 1) {
    say(`  ${key}: defined at ${ls.join(' and ')} — the last one is what runs`);
    dup += 1;
  }
}
if (!dup) say('  (none)');
say('');

// The `--help` text is its own surface: usage() lines, separate from the HELP
// object. Compare every `trellis <cmd> [sub]` line it prints to the dispatch.
function usageTree(lines) {
  const start = lines.findIndex((l) => /^function usage\(\)/.test(l));
  const end = lines.findIndex((l, i) => i > start && /^}`;?$/.test(l.trim()) || l.startsWith('`;'));
  const found = new Map();
  for (let i = start; i < (end < 0 ? lines.length : end); i += 1) {
    const m = lines[i].match(/^\s*trellis ([a-z0-9-]+)(?: ([a-z0-9-]+))?/);
    if (!m) continue;
    const key = m[2] && !m[2].startsWith('-') ? `${m[1]} ${m[2]}` : m[1];
    const list = found.get(key) ?? [];
    list.push(i + 1);
    found.set(key, list);
  }
  return found;
}
const usage = usageTree(cli);
say('## usage()/--help text vs dispatch');
const usageBad = [];
for (const [key, ls] of usage) {
  const [cmd, sub] = key.split(' ');
  if (cmd.startsWith('-')) continue; // trellis --version / --help are flags, not commands
  if (!real.has(cmd)) { usageBad.push([key, ls, 'command']); continue; }
  if (sub && subcommandTable.get(cmd) && !subcommandTable.get(cmd).includes(sub)) {
    usageBad.push([key, ls, 'subcommand']);
  }
}
if (!usageBad.length) say('  every command line in --help resolves');
for (const [key, ls, kind] of usageBad) say(`  ${kind} not implemented: trellis ${key}  (cli.mjs:${ls.join(',')})`);
say('');
const usageFlat = new Set([...usage.keys()].map((k) => k.split(' ')[0]));
const missingFromUsage = sortSet([...real.keys()].filter((c) => !usageFlat.has(c) && c !== 'version'));
say(`## commands the --help text never mentions (${missingFromUsage.length})`);
say(`  ${missingFromUsage.join(', ') || '(none)'}`);
say('');
say('## declared subcommands with no line in --help');
let subGap = 0;
for (const [cmd, subs] of subcommandTable) {
  const shown = new Set(
    [...usage.keys()].filter((k) => k.startsWith(`${cmd} `)).map((k) => k.split(' ')[1])
  );
  const missing = subs.filter((s) => !shown.has(s));
  if (!missing.length) continue;
  say(`  ${cmd}: ${missing.join(', ')}  (in SUBCOMMANDS, no usage() line)`);
  subGap += 1;
}
if (!subGap) say('  (none)');
say('');
const usageDup = [...usage].filter(([, ls]) => ls.length > 1);
if (usageDup.length) {
  say('## commands listed more than once in --help');
  for (const [key, ls] of usageDup) say(`  trellis ${key}: cli.mjs:${ls.join(', ')}`);
  say('');
}

// -------------------------------------------------------------------- [C] MCP
const mcpText = mcp.join('\n');
const declared = new Map(); // name -> line
for (let i = 0; i < mcp.length; i += 1) {
  const m = mcp[i].match(/^ {4}name: '(trellis_[a-z0-9_]+)'/);
  if (m) declared.set(m[1], i + 1);
}
const declaredNames = sortSet(declared.keys());

// Attribute every trellis_* mention to the tool block that encloses it.
const blocks = [];
for (const [name, line] of declared) {
  const next = mcp.slice(line).findIndex((l) => /^ {4}name: 'trellis_/.test(l));
  blocks.push({ name, from: line, to: next <= 0 ? mcp.length : line + next });
}
const mentions = [];
for (let i = 0; i < mcp.length; i += 1) {
  for (const m of mcp[i].matchAll(/trellis_[a-z0-9_]+/g)) {
    const owner = blocks.find((b) => i + 1 >= b.from && i + 1 < b.to) ?? null;
    mentions.push({ name: m[0], line: i + 1, owner: owner?.name ?? '(outside a tool block)' });
  }
}
const dangling = mentions.filter((m) => !declared.has(m.name) && m.name !== m.owner);

say('# C — MCP: tools declared vs tools pointed at');
say('');
say(`declared tools: ${declaredNames.length}`);
say(declaredNames.join(' '));
say('');
say('## dangling references (a description points at a tool that does not exist)');
if (!dangling.length) say('  (none)');
for (const d of dangling) {
  const line = mcp[d.line - 1].trim().replace(/\s+/g, ' ');
  say(`  ${d.owner} -> ${d.name}  (server.mjs:${d.line})`);
  say(`    ${line.slice(0, 200)}`);
}
say('');
say('## cross-tool references that do resolve (informational)');
for (const m of mentions) {
  if (m.name === m.owner || !declared.has(m.name)) continue;
  say(`  ${m.owner} -> ${m.name}@${m.line}  ok (declared at ${declared.get(m.name)})`);
}
say('');

// -------------------------------------------------- [D] SPEC/README backticks
// A command mention is a backtick span (or an indented code line) whose first
// token is `trellis` or `task`. Compare command and subcommand to [A].
function mdCommands(lines) {
  const found = new Map(); // "cmd sub" -> [line numbers]
  const push = (key, line) => {
    const list = found.get(key) ?? [];
    list.push(line);
    found.set(key, list);
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const spans = [
      ...[...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
      // indented code lines inside fenced blocks
      ...(/^ {2,4}(?:trellis|task|\$ trellis)\b/.test(line) ? [line.trim().replace(/^\$ /, '')] : [])
    ];
    for (const span of spans) {
      const s = span.replace(/^\$ /, '').trim();
      const m = s.match(/^(trellis|task)\s+([a-z0-9-]+)?(?:\s+([a-z0-9-]+))?/);
      if (!m) continue;
      if (m[1] === 'trellis' && !m[2]) continue;
      push([m[1], m[2] ?? '', m[3] ?? ''].join(' '), i + 1);
    }
  }
  return found;
}

function compareMd(label, lines) {
  const commands = mdCommands(lines);
  say(`# D — ${label}: \`trellis\`/\`task\` command mentions vs dispatch`);
  say('');
  const badCmd = [];
  const badSub = [];
  const ok = [];
  for (const [key, ls] of [...commands].sort()) {
    const [head, cmd, sub] = key.split(' ');
    const where = ls.join(',');
    if (head === 'task') {
      // `task <sub>` is shorthand for `trellis task <sub>`; anything else is prose.
      if (!real.has('task')) { badCmd.push([key, where]); continue; }
      if (!subcommandTable.get('task')?.includes(cmd) && cmd !== '') badSub.push([key, where]);
      else ok.push([key, where]);
      continue;
    }
    if (!real.has(cmd)) { badCmd.push([key, where]); continue; }
    if (sub && subcommandTable.get(cmd) && !subcommandTable.get(cmd).includes(sub)) {
      badSub.push([key, where]);
      continue;
    }
    ok.push([key, where]);
  }
  say(`resolved: ${ok.length}  unknown command: ${badCmd.length}  unknown subcommand: ${badSub.length}`);
  say('');
  if (badCmd.length) {
    say('## commands named but not implemented');
    for (const [key, where] of badCmd) say(`  ${key}   (${label} line ${where})`);
    say('');
  }
  if (badSub.length) {
    say('## subcommands named but not implemented (or not listed)');
    for (const [key, where] of badSub) say(`  ${key}   (${label} line ${where})`);
    say('');
  }
  return { commands, badCmd, badSub };
}

compareMd('SPEC.md', spec);
compareMd('README.md', readme);

// ------------------------------------------------------------------ [E] SKILL
say('# E — skills/trellis/SKILL.md: taught commands vs dispatch');
say('');
const skillHits = [];
for (let i = 0; i < skill.length; i += 1) {
  for (const m of skill[i].matchAll(/`(trellis [^`]+|task [a-z0-9-]+[^`]*)`/g)) {
    skillHits.push([m[1].trim(), i + 1]);
  }
  for (const m of skill[i].matchAll(/`(trellis_[a-z0-9_]+)`/g)) {
    skillHits.push([m[1], i + 1]);
  }
}
const skillBad = [];
const skillGood = [];
for (const [text, line] of skillHits) {
  if (text.startsWith('trellis_')) {
    (declared.has(text) ? skillGood : skillBad).push([text, line]);
    continue;
  }
  const s = text.replace(/^\$ /, '');
  const m = s.match(/^(trellis|task)\s+([a-z0-9-]+)(?:\s+([a-z0-9-]+))?/);
  if (!m) continue;
  if (m[1] === 'trellis') {
    if (!real.has(m[2])) { skillBad.push([s, line]); continue; }
    if (m[3] && subcommandTable.get(m[2]) && !subcommandTable.get(m[2]).includes(m[3])) {
      skillBad.push([s, line]);
      continue;
    }
    skillGood.push([s, line]);
    continue;
  }
  if (!subcommandTable.get('task')?.includes(m[2])) { skillBad.push([s, line]); continue; }
  skillGood.push([s, line]);
}
say(`command mentions: ${skillGood.length + skillBad.length}  unresolved: ${skillBad.length}`);
for (const [text, line] of skillBad) say(`  UNRESOLVED  ${text}   (SKILL.md:${line})`);
if (!skillBad.length) say('  (none)');
say('');
say('## resolved mentions');
for (const [text, line] of skillGood) say(`  ok  ${text}  (SKILL.md:${line})`);


// ------------------------------------------------------- [F] flag vocabulary
// A surface that names a flag the parser rejects is worse than one that omits
// it: the user copies the documented line and gets a USAGE error.
function setLiteral(lines, name) {
  const head = new RegExp(`^const ${name} = new Set\\(\\[`);
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) throw new Error(`set ${name} not found`);
  // Sets are either one line (FLAG_OPTIONS) or a block ending in `]);`.
  if (/\]\)\s*;\s*$/.test(lines[start])) {
    return new Set([...lines[start].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]));
  }
  const end = lines.findIndex((l, i) => i > start && /^\]\);/.test(l));
  const body = lines.slice(start + 1, end).join('\n');
  return new Set([...body.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]));
}
const valueOptions = setLiteral(cli, 'VALUE_OPTIONS');
const flagOptions = setLiteral(cli, 'FLAG_OPTIONS');
const globalFlags = setLiteral(cli, 'GLOBAL_FLAGS');
const accepted = new Set([...valueOptions, ...flagOptions, ...globalFlags]);

// Only flags inside a span that IS a trellis/task command count as trellis
// flags. Otherwise `git log --grep` on a line that also mentions trellis
// pollutes the vocabulary.
function commandSpans(lines) {
  const spans = [];
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/`([^`]+)`/g)) {
      const text = m[1].replace(/^\$ /, '').trim();
      if (/^(trellis|task)\s/.test(text)) spans.push([text, i + 1]);
    }
    if (/^ {2,4}(?:trellis|task)\b/.test(line)) spans.push([line.trim(), i + 1]);
  });
  return spans;
}

function flagsIn(lines, raw = false) {
  const hits = new Map();
  // HELP entries are single-quoted usage strings, not backticked spans.
  const items = raw
    ? lines.flatMap((line, i) => [...line.matchAll(/'(trellis [^']+)'/g)].map((m) => [m[1], i + 1]))
    : commandSpans(lines);
  for (const [text, line] of items) {
    if (/git\s+log|git\s+worktree|npm\s|node\s+/.test(text)) continue;
    for (const m of text.matchAll(/--([a-z][a-z0-9-]*)/g)) {
      const list = hits.get(m[1]) ?? [];
      list.push(line);
      hits.set(m[1], list);
    }
  }
  return hits;
}

say('# F — flag vocabulary: names used per surface vs names the parser accepts');
say('');
say(`parser accepts ${accepted.size} flags: VALUE_OPTIONS ${valueOptions.size}, FLAG_OPTIONS ${flagOptions.size}, GLOBAL ${globalFlags.size}`);
say('');
for (const [label, lines, raw] of [
  ['SPEC.md', spec],
  ['README.md', readme],
  ['SKILL.md', skill],
  ['cli.mjs HELP', cli.slice(344, 420), true]
]) {
  const hits = flagsIn(lines, Boolean(raw));
  const bad = [...hits].filter(([flag]) => !accepted.has(flag));
  say(`## ${label}: ${hits.size} distinct --flags in trellis/task commands, ${bad.length} not accepted by the parser`);
  for (const [flag, ls] of bad) say(`  --${flag}  (${label} line ${ls.slice(0, 6).join(',')})`);
  if (!bad.length) say('  (none)');
  say('');
}

process.stdout.write(out.join('\n') + '\n');
