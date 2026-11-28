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
    const pre2 = li2.children.find((c) => c.tagName === 'PRE');
    assert.ok(pre2, 'second list item should contain a <pre> code block');
    assert.equal(pre2.className, 'md-code');
    assert.equal(pre2.children[0].dataset.lang, 'powershell');
    assert.equal(pre2.children[0].textContent, 'cd "C:\\path\\to\\YourUnityProject"');

    const li3 = ol.children[2];
    const pre3 = li3.children.find((c) => c.tagName === 'PRE');
    assert.ok(pre3, 'third list item should contain a <pre> code block');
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
    const pre0 = ul.children[0].children.find((c) => c.tagName === 'PRE');
    assert.equal(pre0.children[0].dataset.lang, 'markdown');
    assert.equal(pre0.children[0].textContent, '```js\nconsole.log(1);\n```');
    const pre1 = ul.children[1].children.find((c) => c.tagName === 'PRE');
    assert.equal(pre1.children[0].dataset.lang, 'sh');
    assert.equal(pre1.children[0].textContent, 'echo ok');
  });
});
