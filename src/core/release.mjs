/**
 * Release version invariants. The project published 15 releases in four days
 * and once shipped a version whose tag, `package.json`, `PROTOCOL_VERSION` and
 * CHANGELOG entry disagreed; nothing failed, so nothing was noticed.
 */
export function releaseProblems({ version, protocolVersion, changelogVersion, tag = null }) {
  const failures = [];
  if (!/^\d+\.\d+\.\d+$/.test(String(version ?? ''))) {
    failures.push(`package.json version '${version}' is not x.y.z`);
  }
  if (protocolVersion !== version) {
    failures.push(`PROTOCOL_VERSION '${protocolVersion}' != package.json '${version}'`);
  }
  if (changelogVersion !== version) {
    failures.push(`CHANGELOG top entry '${changelogVersion}' != package.json '${version}'`);
  }
  if (tag !== null && tag !== `v${version}`) {
    failures.push(`git tag '${tag}' != v${version}`);
  }
  return failures;
}

/** The first released version heading in CHANGELOG.md, e.g. `0.9.70`. */
export function changelogVersion(text) {
  const match = /^##\s+\[(\d+\.\d+\.\d+)\]/m.exec(text ?? '');
  return match ? match[1] : null;
}
