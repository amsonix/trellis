import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const builder = resolve(root, 'scripts/desktop/node_modules/electron-builder/cli.js');

export function desktopBuildArguments(target, platform = process.platform) {
  const argsByTarget = { dir: ['--dir'], mac: ['--mac', 'dmg'], win: ['--win', 'nsis'], linux: ['--linux', 'AppImage', 'deb'] };
  if (!Object.hasOwn(argsByTarget, target)) throw new Error('Usage: node scripts/desktop/build.mjs <dir|mac|win|linux>');
  if (target === 'mac' && platform !== 'darwin') throw new Error('macOS packages must be built on macOS');
  if (target === 'win' && platform !== 'win32') throw new Error('Windows packages must be built on Windows');
  if (target === 'linux' && platform !== 'linux') throw new Error('Linux packages must be built on Linux');
  return argsByTarget[target];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] ?? 'dir';
  const result = spawnSync(process.execPath, [builder, '--projectDir', root, '--config', resolve(root, 'scripts/desktop/electron-builder.yml'), ...desktopBuildArguments(target)], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
