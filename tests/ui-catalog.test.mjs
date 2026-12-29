import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parse, preprocess } from 'svelte/compiler';

const kit = 'src/components/uikit-v3';
const read = file => readFileSync(file, 'utf8');

test('every primitive is public, documented and has an inspector target in its template', async () => {
  const files = readdirSync(kit).filter(name => name.endsWith('.svelte'));
  const registry = read(join(kit, 'index.ts'));
  const docs = read('.claude/uikit-v3.md');
  const exports = [...registry.matchAll(/export \{ default as (Ui\w+) \} from '\.\/(\w+\.svelte)'/g)];
  assert.ok(files.length >= 40);
  assert.deepEqual(exports.map(match => match[2]).sort(), files.sort());
  for (const [, name, file] of exports) {
    assert.equal(file, `${name}.svelte`);
    assert.ok(docs.includes('`' + name + '`'), `Missing from the catalogue: ${name}`);
    // Omit styles (including SCSS) rather than counting a selector as a marker.
    const { code: source } = await preprocess(read(join(kit, file)), { style: () => ({ code: '' }) });
    const { fragment } = parse(source, { modern: true, filename: file });
    const template = source.slice(fragment.start, fragment.end);
    // Sheets and drawers forward their exact marker to the shared native dialog.
    if (name === 'UiModal') {
      assert.match(template, /<dialog\s[^>]*data-ukv3=\{component\}/);
    } else {
      assert.match(template, new RegExp(`<[^>]+\\sdata-ukv3="${name}"`), file);
    }
    assert.doesNotMatch(source, /from ['"][^'"]*\/(?:views|services|comments|anime|collections|feed)\//, file);
  }
});

test('the app exposes one UI catalogue and glyph imports stay in the shared pool', () => {
  const links = [];
  const routes = [];
  for (const file of readdirSync('src', { recursive: true })) {
    if (!/\.(?:svelte|ts|scss)$/.test(file)) continue;
    const source = read(join('src', file));
    assert.doesNotMatch(source, /\buikit-v[12]\b|\bUiV[12][A-Z]|\bui-v[12]-/, file);
    if (!file.includes(join('uikit-v3', 'icons'))) assert.doesNotMatch(source, /from ['"]lucide['"]/, file);
    if (!file.endsWith('.svelte')) continue;
    for (const match of source.matchAll(/navigate\(['"](\/uikit[^'"]*)['"]/g)) links.push(match[1]);
    for (const match of source.matchAll(/path === ['"](\/uikit[^'"]*)['"]/g)) routes.push(match[1]);
  }
  assert.deepEqual(routes, ['/uikit-v3']);
  assert.deepEqual(links, routes);
});
