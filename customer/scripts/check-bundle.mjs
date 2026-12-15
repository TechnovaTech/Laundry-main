/**
 * Is the bundle inside the native projects actually the current one?
 *
 * Opening Xcode or Android Studio builds the native wrapper; it does not
 * rebuild the web app. dist/ and the two public/ folders are gitignored, so a
 * `git pull` updates the source and leaves the bundle that ships untouched.
 *
 * That is how a build went out with a crash that had already been fixed: the
 * fix was in the working tree, the old bundle was in ios/App/App/public, and
 * nothing said the two disagreed.
 *
 * This compares the newest source file against the bundle each platform would
 * ship and says plainly which is older. Run it before opening either IDE:
 *
 *   npm run check:bundle
 */
import { readdirSync, statSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not url.pathname: the latter keeps the percent-encoding, so a
// project under "OFFICE WORK" came out as "OFFICE%20WORK" and nothing resolved.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const TARGETS = [
  { name: 'iOS     ', dir: join(ROOT, 'ios/App/App/public') },
  { name: 'Android ', dir: join(ROOT, 'android/app/src/main/assets/public') },
];

/** Newest mtime under a directory, skipping the noise. */
function newest(dir, skip = []) {
  let latest = 0;
  let which = '';
  const walk = (d) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (skip.includes(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const m = statSync(p).mtimeMs;
        if (m > latest) {
          latest = m;
          which = p.slice(ROOT.length + 1);
        }
      }
    }
  };
  walk(dir);
  return { latest, which };
}

const source = newest(join(ROOT, 'src'));
if (!source.latest) {
  console.error('src/ not found — run this from the customer folder.');
  process.exit(1);
}

const when = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
console.log('newest source :', when(source.latest), ' ', source.which);
console.log('');

let stale = false;

for (const { name, dir } of TARGETS) {
  if (!existsSync(dir)) {
    console.log(name, ': no native project here (skipped)');
    continue;
  }
  const bundle = newest(dir);
  if (!bundle.latest) {
    console.log(name, ': EMPTY — run `npx cap sync` before building');
    stale = true;
    continue;
  }

  // A minute of slack: the copy finishes a moment after the build.
  const behind = source.latest - bundle.latest > 60_000;
  const index = join(dir, 'index.html');
  let entry = '';
  if (existsSync(index)) {
    const m = readFileSync(index, 'utf8').match(/assets\/index-[A-Za-z0-9_-]+\.js/);
    entry = m ? m[0] : '';
  }

  console.log(
    name,
    ':',
    when(bundle.latest),
    behind ? '  STALE — older than the source' : '  up to date',
    entry ? '\n           serves ' + entry : ''
  );
  if (behind) stale = true;
}

console.log('');
if (stale) {
  console.log('The bundle that would ship is older than the code.');
  console.log('Run `npm run xcode` or `npm run studio` — those build and sync first.');
  process.exit(1);
}
console.log('Both bundles match the source. Safe to build.');
