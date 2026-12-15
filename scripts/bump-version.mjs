// Raises the version in manifest.json, package.json and package-lock.json
// together. Usage: npm run bump -- patch | minor | major | 1.2.3
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url);
const manifestFile = new URL('manifest.json', root);

function fail(message) {
  console.error(message);
  process.exit(1);
}

const wanted = process.argv[2];
const manifest = readFileSync(manifestFile, 'utf8');
// The manifest counts: it is the version Chrome and the Web Store use.
const current = JSON.parse(manifest).version;
const [major, minor, patch] = current.split('.').map(Number);

const next =
  { major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[wanted] ?? wanted;

if (!/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(next ?? '')) {
  fail(`Usage: npm run bump -- patch | minor | major | 1.2.3  (now ${current})`);
}
const parts = next.split('.').map(Number);
if (parts.some((part) => part > 65535)) fail('Chrome allows no version part above 65535.');

// The Web Store refuses an upload that is not higher than the last one.
const firstDifference = parts.map((part, i) => part - [major, minor, patch][i]).find((d) => d !== 0) ?? 0;
if (firstDifference <= 0) fail(`${next} is not higher than the current version, ${current}.`);

execFileSync('npm', ['version', next, '--no-git-tag-version', '--allow-same-version'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
// Only the number is replaced, so the rest of the file keeps its layout.
writeFileSync(manifestFile, manifest.replace(/("version"\s*:\s*")[^"]*"/, `$1${next}"`));

console.log(`Version ${current} -> ${next}. Next: npm run package`);
