'use strict';

// The shared Markdown renderer's parser, loaded under Node through its guarded module.exports.
// The DOM half is covered by the browser specs (app-doc.spec.js, pages.spec.js).
const assert = require('node:assert/strict');
const test = require('node:test');

const { parseMarkdown } = require('../pages/markdown.js');
const chatMd = require('../pages/md.js');

function fakeDocument() {
  function makeNode(tag) {
    return {
      tagName: tag.toUpperCase(),
      className: '',
      dataset: {},
      children: [],
      _text: '',
      get textContent() {
        return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text;
      },
      set textContent(v) {
        this._text = String(v);
        this.children = [];
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
    };
  }
  return {
    createElement: makeNode,
    createTextNode(text) {
      return { tagName: '#text', textContent: String(text), children: [] };
    },
  };
}

function withFakeDocument(fn) {
  const prev = global.document;
  global.document = fakeDocument();
  try {
    return fn(global.document);
  } finally {
    if (prev === undefined) delete global.document;
    else global.document = prev;
  }
}

function codeBlock(parent) {
  return parent.children.find((node) => node.className === 'md-code-block')?.children[0];
}

test('frontmatter, headings, tables and lists parse as the document page expects', () => {
  const parsed = parseMarkdown('---\nslug: dark\nstatus: approved # note\n---\n\n# Title\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- one\n- two\n');
  assert.deepEqual(parsed.frontmatter, [['slug', 'dark'], ['status', 'approved']]);
  assert.deepEqual(parsed.blocks.map((b) => b.type), ['heading', 'table', 'list']);
  assert.deepEqual(parsed.blocks[1].rows, [['1', '2']]);
  assert.equal(parsed.blocks[2].items.length, 2);
});

test('document parser renders indented fenced code blocks inside list items', () => {
  const md = [
    '1. Close Unity so it is not mid-import.',
    '2. Open PowerShell in your Unity project folder:',
    '   ```powershell',
    '   cd "C:\\path\\to\\YourUnityProject"',
    '   ```',
    '3. Download GitHub\'s standard Unity ignore file:',
    '',
    '   ```powershell',
    '   curl.exe -L https://example.com/Unity.gitignore -o .gitignore',
    '',
    '     # extra indent preserved',
    '   ```',
    '   Then check the file.',
  ].join('\n');

  const parsed = parseMarkdown(md);
  assert.equal(parsed.blocks.length, 1);
  assert.equal(parsed.blocks[0].type, 'list');
  assert.equal(parsed.blocks[0].ordered, true);
  assert.equal(parsed.blocks[0].items.length, 3);

  const item2 = parsed.blocks[0].items[1];
  assert.equal(item2.text, 'Open PowerShell in your Unity project folder:');
  assert.deepEqual(item2.children, [
    { type: 'code', lang: 'powershell', text: 'cd "C:\\path\\to\\YourUnityProject"' },
  ]);

  const item3 = parsed.blocks[0].items[2];
  assert.equal(item3.text, "Download GitHub's standard Unity ignore file:");
  assert.deepEqual(item3.children, [
    {
      type: 'code',
      lang: 'powershell',
      text: 'curl.exe -L https://example.com/Unity.gitignore -o .gitignore\n\n  # extra indent preserved',
    },
    { type: 'paragraph', text: 'Then check the file.' },
  ]);
});

test('chat renderer renders indented fenced code blocks inside list items', () => {
  const md = [
    '1. Close Unity so it is not mid-import.',
    '2. Open PowerShell in your Unity project folder:',
    '   ```powershell',
    '   cd "C:\\path\\to\\YourUnityProject"',
    '   ```',
    '3. Download GitHub\'s standard Unity ignore file:',
    '',
    '   ```powershell',
    '   curl.exe -L https://example.com/Unity.gitignore -o .gitignore',
    '',
    '     # extra indent preserved',
    '   ```',
    '   Then check the file.',
  ].join('\n');

  withFakeDocument((doc) => {
    const root = doc.createElement('div');
    chatMd.render(md, root);

    assert.equal(root.children.length, 1);
    const ol = root.children[0];
    assert.equal(ol.tagName, 'OL');
    assert.equal(ol.children.length, 3);

    const li2 = ol.children[1];
    const pre2 = codeBlock(li2);
    assert.equal(pre2.tagName, 'PRE');
    assert.equal(pre2.className, 'md-code');
    assert.equal(pre2.children[0].dataset.lang, 'powershell');
    assert.equal(pre2.children[0].textContent, 'cd "C:\\path\\to\\YourUnityProject"');

    const li3 = ol.children[2];
    const pre3 = codeBlock(li3);
    assert.equal(pre3.tagName, 'PRE');
    assert.equal(pre3.children[0].dataset.lang, 'powershell');
    assert.equal(
      pre3.children[0].textContent,
      'curl.exe -L https://example.com/Unity.gitignore -o .gitignore\n\n  # extra indent preserved',
    );
    assert.ok(li3.textContent.includes('Then check the file.'));
  });
});

test('fenced code block inside a bullet list supports tildes and longer fences', () => {
  const md = [
    '- Show a markdown snippet:',
    '  ````markdown',
    '  ```js',
    '  console.log(1);',
    '  ```',
    '  ````',
    '- Tilde fence:',
    '  ~~~sh',
    '  echo ok',
    '  ~~~',
  ].join('\n');

  const parsed = parseMarkdown(md);
  assert.equal(parsed.blocks.length, 1);
  assert.equal(parsed.blocks[0].items[0].children[0].text, '```js\nconsole.log(1);\n```');
  assert.equal(parsed.blocks[0].items[1].children[0].text, 'echo ok');

  withFakeDocument((doc) => {
    const root = doc.createElement('div');
    chatMd.render(md, root);
    const ul = root.children[0];
    assert.equal(ul.tagName, 'UL');
    assert.equal(ul.children.length, 2);
    const pre0 = codeBlock(ul.children[0]);
    assert.equal(pre0.children[0].dataset.lang, 'markdown');
    assert.equal(pre0.children[0].textContent, '```js\nconsole.log(1);\n```');
    const pre1 = codeBlock(ul.children[1]);
    assert.equal(pre1.children[0].dataset.lang, 'sh');
    assert.equal(pre1.children[0].textContent, 'echo ok');
  });
});

test('unclosed fence inside a list item stops at the list item boundary', () => {
  const md = [
    '1. First item:',
    '   ```sh',
    '   echo one',
    '2. Second item',
    '',
    'After list.',
  ].join('\n');

  const parsed = parseMarkdown(md);
  assert.deepEqual(parsed.blocks.map((b) => b.type), ['list', 'paragraph']);
  assert.equal(parsed.blocks[0].items.length, 2);
  assert.deepEqual(parsed.blocks[0].items[0].children, [{ type: 'code', lang: 'sh', text: 'echo one' }]);
  assert.equal(parsed.blocks[0].items[1].text, 'Second item');
  assert.equal(parsed.blocks[1].text, 'After list.');

  withFakeDocument((doc) => {
    const root = doc.createElement('div');
    chatMd.render(md, root);
    assert.deepEqual(root.children.map((c) => c.tagName), ['OL', 'P']);
    assert.equal(root.children[0].children.length, 2);
    const pre = codeBlock(root.children[0].children[0]);
    assert.equal(pre.children[0].textContent, 'echo one');
    assert.equal(root.children[0].children[1].textContent, 'Second item');
    assert.equal(root.children[1].textContent, 'After list.');
  });
});

test('two-space fence after a blank line under a numbered item stays standalone', () => {
  const md = [
    '1. List item',
    '',
    '  ```sh',
    '  echo standalone',
    '  ```',
  ].join('\n');

  const parsed = parseMarkdown(md);
  assert.deepEqual(parsed.blocks.map((b) => b.type), ['list', 'code']);
  assert.equal(parsed.blocks[0].items[0].children.length, 0);
  assert.equal(parsed.blocks[1].text, 'echo standalone');

  withFakeDocument((doc) => {
    const root = doc.createElement('div');
    chatMd.render(md, root);
    assert.equal(root.children.length, 2);
    assert.equal(root.children[0].tagName, 'OL');
    assert.equal(codeBlock(root).children[0].textContent, 'echo standalone');
  });
});

test('tab-indented fences inside bullets work in both document and chat renderers', () => {
  const md = [
    '- Bullet item:',
    '\t```sh',
    '\techo tabbed',
    '\t```',
  ].join('\n');

  const parsed = parseMarkdown(md);
  assert.equal(parsed.blocks.length, 1);
  assert.deepEqual(parsed.blocks[0].items[0].children, [{ type: 'code', lang: 'sh', text: 'echo tabbed' }]);

  withFakeDocument((doc) => {
    const root = doc.createElement('div');
    chatMd.render(md, root);
    assert.equal(root.children.length, 1);
    const pre = codeBlock(root.children[0].children[0]);
    assert.ok(pre);
    assert.equal(pre.children[0].textContent, 'echo tabbed');
  });
});

test('nested bullet list with a fenced code block stays nested inside its numbered item', () => {
  const md = [
    '1. First',
    '   - Nested bullet:',
    '     ```sh',
    '     echo nested',
    '     ```',
    '2. Second',
  ].join('\n');

  const parsed = parseMarkdown(md);
  assert.equal(parsed.blocks.length, 1);
  assert.equal(parsed.blocks[0].items.length, 2);
  assert.equal(parsed.blocks[0].items[0].children[0].type, 'list');
  assert.deepEqual(parsed.blocks[0].items[0].children[0].items[0].children, [
    { type: 'code', lang: 'sh', text: 'echo nested' },
  ]);

  withFakeDocument((doc) => {
    const root = doc.createElement('div');
    chatMd.render(md, root);
    assert.equal(root.children.length, 1);
    const ol = root.children[0];
    assert.equal(ol.tagName, 'OL');
    assert.equal(ol.children.length, 2);
    const nestedUl = ol.children[0].children.find((c) => c.tagName === 'UL');
    assert.ok(nestedUl, 'nested bullet list should stay inside first <li>');
    const pre = codeBlock(nestedUl.children[0]);
    assert.ok(pre);
    assert.equal(pre.children[0].textContent, 'echo nested');
    assert.equal(ol.children[1].textContent, 'Second');
  });
});

test('chat plan anchors carry the original href and rendered conversation, keeping visible text', () => {
  withFakeDocument(doc => {
    const owner = 'conversation&test';
    const traced = '/some/checkout/wc/abc/docs/plans/draft/PLAN.md:42';
    const encoded = 'docs/plans/%64raft/PLAN.md?x=y';
    const canonical = '/wheelchair/app/doc?thread=abc&file=PLAN.md';
    const outside = 'https://example.com/docs/plans/draft/PLAN.md';
    const generic = 'other/docs/plans/draft/PLAN.md';
    const source = [
      `- **[draft](${traced})**`,
      `- [relative](${encoded})`,
      `- [canonical](${canonical})`,
      `- [outside](${outside})`,
      `- [generic](${generic})`,
      '- [blocked](javascript:alert)',
    ].join('\n');
    const root = doc.createElement('div');
    chatMd.render(source, root, owner);
    const items = root.children[0].children;
    const wrapped = href => '/wheelchair/app/doc?owner=' + encodeURIComponent(owner) + '&path=' + encodeURIComponent(href);
    assert.equal(items[0].children[0].children[0].href, wrapped(traced));
    assert.equal(items[1].children[0].href, wrapped(encoded));
    assert.equal(items[2].children[0].href, canonical);
    assert.equal(items[3].children[0].href, outside);
    assert.equal(items[3].children[0].target, '_blank');
    assert.equal(items[4].children[0].href, generic);
    assert.equal(items[5].children[0].tagName, '#text');
    assert.equal(chatMd.text(source), 'draft\nrelative\ncanonical\noutside\ngeneric\nblocked');
  });
});
