// Runs the CLI in this process so V8 covers src/cli.mjs deterministically.
// The spawn-based suites stay for end-to-end behaviour but their coverage is
// not collected (test/disable-child-coverage.mjs), which is what made the same
// suite report cli.mjs branches anywhere between 57% and 63%.
import { main } from '../src/cli.mjs';

export async function runCli(argv) {
  const out = [];
  const err = [];
  const log = console.log;
  const error = console.error;
  console.log = (...args) => out.push(args.map(String).join(' '));
  console.error = (...args) => err.push(args.map(String).join(' '));
  try {
    const code = await main(argv);
    return { code, stdout: out.join('\n'), stderr: err.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}
