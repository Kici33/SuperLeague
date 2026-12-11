import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const directory = process.argv[2];
const tag = process.env.GITHUB_REF_NAME;
const repository = process.env.GITHUB_REPOSITORY;
const expectedVersion = tag.slice(1);
const publicDownloadRoot = `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/`;
const release = readJson('release.json');
assert.equal(release.isDraft, true, 'Refusing to overwrite an already published release.');
assert.equal(release.isPrerelease, process.env.PRERELEASE === 'true', 'Draft channel does not match the tag.');
assert.equal(release.tagName, tag, 'Draft tag does not match the requested tag.');

const publicKey = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater.pubkey;
const keyPath = join(directory, 'release.pub');
writeFileSync(keyPath, Buffer.from(publicKey, 'base64'));

const assets = readJson('assets.json').flat().filter((asset) => asset.state === 'uploaded');
const manifest = readJson('latest.json');
assert.equal(manifest.version, expectedVersion, 'The updater manifest version must match the tag.');
assert(Number.isFinite(Date.parse(manifest.pub_date)), 'The updater manifest needs a valid publication date.');

const requiredPlatforms = {
  'windows-x86_64': /_x64_.+\.msi$/,
  'windows-x86_64-msi': /_x64_.+\.msi$/,
  'windows-x86_64-nsis': /_x64-setup\.exe$/,
  'darwin-aarch64': /_aarch64\.app\.tar\.gz$/,
  'darwin-aarch64-app': /_aarch64\.app\.tar\.gz$/,
  'darwin-x86_64': /_x64\.app\.tar\.gz$/,
  'darwin-x86_64-app': /_x64\.app\.tar\.gz$/,
};

for (const platform of Object.keys(requiredPlatforms)) {
  assert(manifest.platforms[platform], `Missing updater target ${platform}.`);
}

const verified = new Set();
for (const [platform, entry] of Object.entries(manifest.platforms)) {
  // Tauri Action v1 uses authenticated API URLs for draft assets. Published
  // manifests use public download URLs that older installations can fetch.
  const asset = assets.find(({ name, url }) => url === entry.url || publicUrl(name) === entry.url);
  assert(asset, `Updater target ${platform} does not point to an asset of this release.`);
  assert(requiredPlatforms[platform]?.test(asset.name), `Updater target ${platform} references the wrong bundle.`);
  const artifactPath = verifiedAssetPath(asset.name);
  const signatureFile = readFileSync(verifiedAssetPath(`${asset.name}.sig`), 'utf8').trim();
  assert.equal(entry.signature.trim(), signatureFile, `Manifest signature differs from ${asset.name}.sig.`);

  if (!verified.has(asset.name)) {
    const signaturePath = join(directory, `${asset.name}.minisig`);
    const signature = Buffer.from(signatureFile, 'base64').toString('utf8');
    writeFileSync(signaturePath, signature.endsWith('\n') ? signature : `${signature}\n`);
    execFileSync('minisign', ['-Vm', artifactPath, '-p', keyPath, '-x', signaturePath], { stdio: 'inherit' });
    const trustedComment = signature.split('\n')[2]?.trimEnd();
    assert(trustedComment?.startsWith('trusted comment: ') && trustedComment.split('\t').includes(`version:${expectedVersion}`),
      `${asset.name} does not have the expected signed version.`);
    verified.add(asset.name);
  }

  entry.url = publicUrl(asset.name);
}

for (const arch of ['aarch64', 'x64']) {
  const image = assets.find(({ name }) => name.endsWith(`_${arch}.dmg`));
  assert(image, `Missing ${arch} macOS installer.`);
  verifiedAssetPath(image.name);
}

writeFileSync(join(directory, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

function readJson(name) {
  return JSON.parse(readFileSync(join(directory, name), 'utf8'));
}

function publicUrl(name) {
  return `${publicDownloadRoot}${encodeURIComponent(name)}`;
}

function verifiedAssetPath(name) {
  const asset = assets.find((candidate) => candidate.name === name);
  const path = join(directory, name);
  assert(asset?.size > 0 && statSync(path).size === asset.size, `Missing or incomplete release asset ${name}.`);
  return path;
}
