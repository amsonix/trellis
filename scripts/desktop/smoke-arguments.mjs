export function desktopSmokeArguments(platform, env) {
  if (platform === 'linux' && env.CI === 'true' && env.GITHUB_ACTIONS === 'true' && env.TRELLIS_DESKTOP_SMOKE_PROJECT) return ['--no-sandbox'];
  return [];
}
