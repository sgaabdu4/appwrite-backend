import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { folders, referenceBytes, split, sync } from './sync_official.mjs';

const unformatted = () => {};

const git = (work, ...args) =>
  execFileSync('git', ['-C', work, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args])
    .toString()
    .trim();

const write = (root, files) => {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
};

const tree = (folder) =>
  Object.fromEntries(
    readdirSync(folder, { recursive: true })
      .map(String)
      .filter((name) => statSync(join(folder, name)).isFile())
      .sort()
      .map((name) => [name.split('\\').join('/'), readFileSync(join(folder, name), 'utf8')]),
  );

const long = (from, to) => Array.from({ length: to - from }, (_, index) => `## Part ${from + index}\n${'x'.repeat(9000)}\n`).join('');

const upstream = () => {
  const root = mkdtempSync(join(tmpdir(), 'upstream-'));
  git(root, 'init', '-q');
  git(root, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  write(root, {
    LICENSE: 'license one\n',
    'README.md': 'repository readme\n',
    'skills/demo/SKILL.md': '---\nname: demo\nmetadata:\n  a: b\n---\n\n# Demo\n',
    'skills/demo/references/long.md': `---\ntitle: kept\n---\n${long(0, 5)}`,
    'skills/demo/CHANGELOG.md': '# Changes\n',
    'skills/demo/references/rule.md': 'rule one\n',
    'skills/other/SKILL.md': '# Other\n',
  });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'seed');
  const first = git(root, 'rev-parse', 'HEAD');
  write(root, { LICENSE: 'license two\n', 'skills/demo/references/rule.md': 'rule two\n' });
  git(root, 'commit', '-qam', 'change');
  return { url: pathToFileURL(root).href, first, second: git(root, 'rev-parse', 'HEAD') };
};

const record = (folder, commit) => {
  const text = `${JSON.stringify({ repo: 'owner/name', path: 'skills/demo', commit }, null, 2)}\n`;
  write(folder, { 'SOURCE.json': text });
  return text;
};

test('sync rebuilds the folder exactly from the recorded commit', () => {
  const { url, first } = upstream();
  const folder = join(mkdtempSync(join(tmpdir(), 'official-')), 'demo');
  const recorded = record(folder, first);
  write(folder, { 'stray.md': 'left over\n', 'references/rule.md': 'edited by hand\n' });

  sync(folder, { url, formatter: unformatted });

  assert.deepEqual(tree(folder), {
    LICENSE: 'license one\n',
    'SOURCE.json': recorded,
    'guide.md': '# Demo\n',
    'references/long.md': `---\ntitle: kept\n---\n${long(0, 3)}\nContinued in [long-2.md](long-2.md).\n`,
    'references/long-2.md': long(3, 5),
    'references/rule.md': 'rule one\n',
  });
});

test('bump moves the recorded commit to the upstream head', () => {
  const { url, first, second } = upstream();
  const folder = join(mkdtempSync(join(tmpdir(), 'official-')), 'demo');
  record(folder, first);

  sync(folder, { url, bump: true, formatter: unformatted });

  assert.equal(JSON.parse(readFileSync(join(folder, 'SOURCE.json'), 'utf8')).commit, second);
  assert.equal(readFileSync(join(folder, 'LICENSE'), 'utf8'), 'license two\n');
  assert.equal(readFileSync(join(folder, 'references/rule.md'), 'utf8'), 'rule two\n');
});

test('an oversized reference splits at headings the same way every time', () => {
  const fenced = '```bash\n## a shell comment, not a heading\n```\n';
  const half = Math.floor(referenceBytes / 2);
  const text = `# Title\n## One\n${'a'.repeat(half)}\n${fenced}## Two\n${'b'.repeat(half)}\n## Three\nc\n`;

  const parts = split('references/big.md', text);

  assert.deepEqual(parts, split('references/big.md', text));
  assert.deepEqual([...parts.keys()], ['references/big.md', 'references/big-2.md']);
  assert.ok(parts.get('references/big.md').endsWith('\n\nContinued in [big-2.md](big-2.md).\n'));
  assert.ok(parts.get('references/big-2.md').startsWith('## Two\n'));
  assert.ok(parts.get('references/big.md').includes(fenced));
  for (const part of parts.values()) assert.ok(Buffer.byteLength(part) <= referenceBytes);
  const small = '# Title\n## One\nshort\n';
  assert.deepEqual(split('a.md', small), new Map([['a.md', small]]));
  assert.throws(() => split('big.md', `## One\n${'a'.repeat(referenceBytes)}`), /one section is over/u);
});

const skill = new URL('../skills/appwrite-backend/', import.meta.url);
const skillText = readFileSync(new URL('SKILL.md', skill), 'utf8');

test('each embedded folder records its source and license, and no folder holds a SKILL.md', () => {
  const found = folders();
  assert.ok(found.length > 0);
  for (const folder of found) {
    const name = folder.split(/[\\/]/u).at(-1);
    const source = JSON.parse(readFileSync(join(folder, 'SOURCE.json'), 'utf8'));
    assert.deepEqual(Object.keys(source), ['repo', 'path', 'commit']);
    assert.equal(source.repo, 'appwrite/skills');
    assert.equal(source.path, `skills/${name}`);
    assert.match(source.commit, /^[0-9a-f]{40}$/u);
    assert.ok(existsSync(join(folder, 'LICENSE')), `${name}: LICENSE`);
    assert.ok(!Object.keys(tree(folder)).some((file) => file.endsWith('SKILL.md')), `${name}: SKILL.md`);
    for (const file of Object.keys(tree(folder)).filter((file) => file.endsWith('.md'))) {
      assert.ok(statSync(join(folder, file)).size <= referenceBytes, `${name}/${file} is over ${referenceBytes} bytes`);
    }
  }
});

const routed = (text) => {
  const linked = [...text.matchAll(/\]\((references\/official\/[^)#\s/]+)[^)]*\)/gu)].map((match) => match[1]);
  const row = text.match(/`references\/official\/appwrite-<language>\/guide\.md`: ([a-z, ]+);/u);
  const languages = row ? row[1].split(', ').map((language) => `references/official/appwrite-${language}`) : [];
  return [...new Set([...linked, ...languages])].sort();
};

test('each official row names its folders and the differences ours keeps, and each link resolves', () => {
  const skill = new URL('../skills/appwrite-backend/', import.meta.url);
  const text = readFileSync(new URL('SKILL.md', skill), 'utf8');
  const route = text.split('## Route')[1].split('\n## ')[0];
  const embedded = folders().map((folder) => `references/official/${folder.split(/[\\/]/u).at(-1)}`);
  assert.deepEqual(routed(route), embedded);
  const officialRows = route.split('\n').filter((row) => routed(row).length);
  assert.ok(officialRows.length && officialRows.every((row) => row.includes('; ours: ')), officialRows.join('\n'));
  assert.doesNotMatch(route, /wins on conflict/u);
  for (const match of text.matchAll(/\]\((references\/[^)#\s]+)[^)]*\)/gu)) {
    assert.ok(existsSync(new URL(match[1], skill)), `${match[1]} is missing`);
  }
  assert.deepEqual(routed('[x](references/official/appwrite-cli/guide.md#flags)'), ['references/official/appwrite-cli']);
  assert.deepEqual(routed('`references/official/appwrite-<language>/guide.md`: go, rust;'), [
    'references/official/appwrite-go',
    'references/official/appwrite-rust',
  ]);
});
