// Rebuilds each references/official/<skill>/ folder exactly from the upstream commit its SOURCE.json records; --bump moves it to the upstream head first.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// A host that scans for SKILL.md at any depth would load a nested one as a separate skill.
const renamed = new Map([['SKILL.md', 'guide.md']]);
const frontmatter = /^---\n[\s\S]*?\n---\n+/u;
const dropped = new Set(['CHANGELOG.md', '_contributing.md', '_template.md']);
export const referenceBytes = 36000;
const fence = /^\s*(?:`{3,}|~{3,})/u;

const git = (work, ...args) => execFileSync('git', ['-C', work, ...args], { maxBuffer: 1 << 28 });

export const folders = (base = root) =>
  readdirSync(join(base, 'skills'), { withFileTypes: true })
    .filter((skill) => skill.isDirectory())
    .flatMap((skill) => {
      const official = join(base, 'skills', skill.name, 'references', 'official');
      try {
        return readdirSync(official, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => join(official, entry.name));
      } catch {
        return [];
      }
    })
    .sort();

const head = (url) => {
  const work = mkdtempSync(join(tmpdir(), 'official-'));
  try {
    const sha = git(work, 'ls-remote', url, 'HEAD').toString().split(/\s/u)[0];
    if (!sha) throw new Error(`${url}: no HEAD`);
    return sha;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

const upstreamFiles = (url, commit, path) => {
  const work = mkdtempSync(join(tmpdir(), 'official-'));
  try {
    git(work, 'init', '-q');
    git(work, 'fetch', '-q', '--depth=1', url, commit);
    const listed = git(work, 'ls-tree', '-r', '-z', 'FETCH_HEAD', '--', 'LICENSE', path).toString().split('\0').filter(Boolean);
    if (!listed.some((line) => line.endsWith('\tLICENSE'))) throw new Error(`${url}: no LICENSE at ${commit}`);
    return new Map(
      listed.map((line) => {
        const [meta, name] = line.split('\t');
        return [name, git(work, 'cat-file', 'blob', meta.split(' ')[2])];
      }),
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

export const split = (name, text) => {
  const sections = [];
  let fenced = false;
  for (const line of text.split(/(?<=\n)/u)) {
    if (fence.test(line)) fenced = !fenced;
    if (!fenced && line.startsWith('## ') && sections.length) sections.push(line);
    else if (sections.length) sections[sections.length - 1] += line;
    else sections.push(line);
  }
  const parts = [''];
  for (const section of sections) {
    if (Buffer.byteLength(section) > referenceBytes - 200) throw new Error(`${name}: one section is over ${referenceBytes} bytes`);
    if (Buffer.byteLength(parts[parts.length - 1] + section) > referenceBytes - 200) parts.push('');
    parts[parts.length - 1] += section;
  }
  const stem = name.replace(/\.md$/u, '');
  const named = parts.map((_, index) => (index ? `${stem}-${index + 1}.md` : name));
  const leaf = named.map((part) => part.split('/').pop());
  return new Map(
    parts.map((content, index) => [
      named[index],
      index + 1 < parts.length ? `${content.replace(/\n+$/u, '')}\n\nContinued in [${leaf[index + 1]}](${leaf[index + 1]}).\n` : content,
    ]),
  );
};

const layout = (files, path) => {
  const built = new Map();
  for (const [name, content] of files) {
    const parts = (name === 'LICENSE' ? name : name.slice(path.length + 1)).split('/');
    if (dropped.has(parts.at(-1))) continue;
    const rename = renamed.get(parts.at(-1));
    if (rename) parts[parts.length - 1] = rename;
    built.set(parts.join('/'), rename ? Buffer.from(content.toString().replace(frontmatter, '')) : content);
  }
  return built;
};

// Hosts that check Markdown format (such as Biome in a project that installs this skill) read these files too.
export const biome = (folder) => {
  const pin = readFileSync(join(root, '.github/workflows/quality.yml'), 'utf8').match(/@biomejs\/biome@[\d.]+/u)[0];
  execFileSync(
    'bunx',
    [
      pin,
      'format',
      '--write',
      '--vcs-enabled=false',
      '--indent-style=space',
      '--line-width=140',
      '--javascript-formatter-quote-style=single',
      folder,
    ],
    { cwd: root, stdio: 'pipe' },
  );
};

const splitOversized = (folder) => {
  for (const name of readdirSync(folder, { recursive: true }).map(String).sort()) {
    if (name.endsWith('.md') && statSync(join(folder, name)).size > referenceBytes) {
      for (const [part, text] of split(name, readFileSync(join(folder, name), 'utf8'))) writeFileSync(join(folder, part), text);
    }
  }
};

export const sync = (folder, { url, bump = false, formatter = biome } = {}) => {
  const record = join(folder, 'SOURCE.json');
  const source = JSON.parse(readFileSync(record, 'utf8'));
  const remote = url ?? `https://github.com/${source.repo}.git`;
  const commit = bump ? head(remote) : source.commit;
  const built = layout(upstreamFiles(remote, commit, source.path), source.path);
  for (const entry of readdirSync(folder)) {
    if (entry !== 'SOURCE.json') rmSync(join(folder, entry), { recursive: true });
  }
  for (const [name, content] of [...built].sort(([a], [b]) => (a < b ? -1 : 1))) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  }
  formatter(folder);
  splitOversized(folder);
  writeFileSync(record, `${JSON.stringify({ repo: source.repo, path: source.path, commit }, null, 2)}\n`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bump = process.argv.includes('--bump');
  for (const folder of folders()) {
    sync(folder, { bump });
    console.log(relative(root, folder));
  }
}
