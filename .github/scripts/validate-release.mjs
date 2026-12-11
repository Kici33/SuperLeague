import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const tag = process.env.GITHUB_REF_NAME;
const taggedVersion = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta\.([1-9]\d*))?$/.exec(tag);
assert(taggedVersion, 'Release tags must look like v1.2.3 or v1.2.3-beta.1.');

const [, major, minor, patch, beta] = taggedVersion;
const version = tag.slice(1);
const tauriConfig = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const appVersion = tauriConfig.version.endsWith('.json')
  ? JSON.parse(readFileSync(resolve('src-tauri', tauriConfig.version), 'utf8')).version
  : tauriConfig.version;
assert.equal(appVersion, version, 'The Tauri application version must match the release tag.');

assert(Number(major) <= 255 && Number(minor) <= 255 && Number(patch) <= 65535,
  'The application version exceeds MSI version limits.');
assert(!beta || Number(beta) <= 65535, 'The beta number exceeds the MSI build number limit.');

const allowedBranches = beta ? ['beta', 'release'] : ['release'];
const onReleaseBranch = allowedBranches.some((branch) => {
  const check = spawnSync('git', ['merge-base', '--is-ancestor', 'HEAD', `refs/remotes/origin/${branch}`]);
  return check.status === 0;
});
assert(onReleaseBranch, `The tagged commit must be on ${allowedBranches.join(' or ')}.`);

appendFileSync(process.env.GITHUB_OUTPUT, [
  `prerelease=${Boolean(beta)}`,
  `wix_version=${major}.${minor}.${patch}.${beta ?? 0}`,
  '',
].join('\n'));
