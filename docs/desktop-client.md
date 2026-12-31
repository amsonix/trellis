# Trellis Desktop Client

The Electron desktop client is a local shell for the existing Trellis project center. It opens an existing project selected with the native folder picker, keeps the service on IPv4 loopback, and shuts it down before the desktop process exits. The Agent workspace retains its existing offline default, one-time run authorization, source checks, and unverified receipt labels.

## Requirements

- Node.js 20 or newer for the repository. Electron 45.8.3 requires Node.js 22.12 or newer to install the development binary.
- macOS ARM64 or x64 for macOS packages, Windows x64 for Windows installers, and Linux x64 for AppImage and deb packages.
- Platform packages are built on their corresponding operating system. Code signing, public distribution, and automatic updates are outside this first delivery.

## Development

From the repository root, run npm run desktop:install once, then npm run desktop:dev. Select an existing Trellis project in the native picker. Canceling the picker exits without initializing or changing a project. The Electron renderer has Node integration disabled, context isolation and sandbox enabled, and access only to the selected project's loopback origin.

## Build and inspect

- npm run desktop:build creates an unpacked development bundle under dist/desktop for the current operating system.
- npm run desktop:package:mac creates unsigned macOS DMG packages.
- npm run desktop:package:win creates an unsigned Windows x64 NSIS installer.
- npm run desktop:package:linux creates Linux x64 AppImage and deb packages.
- npm run desktop:audit -- <bundle-path> checks that the packaged app contains its main process, preload, project center, runtime worker and UI assets while excluding development files. CI also runs the worker IPC smoke against the unpacked executable. The installer smoke mounts the DMG, copies the app to a temporary Applications directory, and launches it. On Windows it silently installs the NSIS package into a temporary directory, launches the installed app, then silently uninstalls it. The GUI smoke checks a temporary valid project's session center and shutdown cleanup, then confirms that an invalid project is refused without writes. The GUI smoke mode requires GitHub Actions CI markers and an explicit smoke-project environment value. It does not enable project-path injection during normal app startup.

The pinned Electron and electron-builder versions are in scripts/desktop/package.json and scripts/desktop/package-lock.json. .github/workflows/desktop.yml builds and audits packages on macOS, Windows and Ubuntu runners. The Linux smoke launches the AppImage with extract-and-run enabled and launches the binary from an extracted deb package under Xvfb. Package jobs do not publish or sign artifacts.

## Limits

A generated package has no Developer ID signature and is intended for local testing. Electron resets its macOS executable to an ad-hoc signature after changing the RunAsNode fuse, so macOS will load the worker child process. This is not Developer ID signing or notarization. Users may see operating-system security prompts. The client does not connect remote Workers, make real model calls by itself, add a protocol updater, or change a selected project's board. The first platform build does not claim signing, notarization or public release readiness.
