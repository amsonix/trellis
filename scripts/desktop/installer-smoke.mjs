import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, chmod, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeInstallerSmokeDirectory } from './package-audit.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const installer = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Usage: node scripts/desktop/installer-smoke.mjs <dmg|nsis-installer|AppImage|deb>');
const base = await mkdtemp(join(tmpdir(),'trellis-installer-smoke-'));
const appSmoke = join(root,'scripts/desktop/app-smoke.mjs');
const node = process.execPath;
function run(command,args,options = {}) {
  const result = spawnSync(command,args,{ encoding:'utf8',timeout:180000,windowsHide:true,...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(basename(command) + ' exited ' + result.status + '\n' + result.stdout + result.stderr);
  return result;
}

try {
  if (process.platform === 'darwin') {
    const mount = join(base,'mounted');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(mount);
    let attached = false;
    try {
      run('hdiutil',['attach',installer,'-nobrowse','-readonly','-mountpoint',mount]);
      attached = true;
      const mountedApp = join(mount,'Trellis.app');
      const app = join(base,'Applications','Trellis.app');
      const { mkdir } = await import('node:fs/promises');
      await mkdir(dirname(app),{ recursive:true });
      run('ditto',[mountedApp,app]);
      run('xattr',['-cr',app]);
      run(node,[appSmoke,join(app,'Contents/MacOS/Trellis')]);
      console.log(JSON.stringify({ ok:true,platform:process.platform,installer,installedApp:app }));
    } finally {
      if (attached) run('hdiutil',['detach',mount,'-quiet']);
    }
  } else if (process.platform === 'win32') {
    const installDir = join(base,'installed');
    run(installer,['/S',`/D=${installDir}`]);
    const executable = join(installDir,'Trellis.exe');
    await readdir(installDir);
    run(node,[appSmoke,executable]);
    const files = await readdir(installDir);
    const uninstaller = files.find(file => /^uninstall.*\.exe$/iu.test(file));
    if (uninstaller) run(join(installDir,uninstaller),['/S']);
    console.log(JSON.stringify({ ok:true,platform:process.platform,installer,installedApp:executable,uninstalled:Boolean(uninstaller) }));
  } else if (process.platform === 'linux') {
    if (installer.endsWith('.AppImage')) {
      await chmod(installer,0o755);
      run(node,[appSmoke,installer],{ env:{ ...process.env, APPIMAGE_EXTRACT_AND_RUN:'1' } });
      console.log(JSON.stringify({ ok:true,platform:process.platform,installer,installedApp:installer,mode:'AppImage extract-and-run' }));
    } else if (installer.endsWith('.deb')) {
      const extracted = join(base,'deb-root');
      run('dpkg-deb',['--extract',installer,extracted]);
      const executable = join(extracted,'opt/Trellis/trellis');
      await access(executable);
      run(node,[appSmoke,executable]);
      console.log(JSON.stringify({ ok:true,platform:process.platform,installer,installedApp:executable,mode:'deb package extraction' }));
    } else {
      throw new Error('Linux installer smoke expects an AppImage or deb package');
    }
  } else {
    throw new Error('Installer smoke is supported only on Linux, macOS and Windows');
  }
} finally {
  await removeInstallerSmokeDirectory(base);
}
