import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';

// The standalone comparison and its notice are distributed byte-for-byte.
// A change to an inline block must not silently invalidate its browser policy.
const demo = new URL('../docs/assessment/demo/', import.meta.url);
const digest = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding);

test('standalone files match the approved release and its exact CSP hashes', async () => {
  const page = await readFile(new URL('index.html', demo));
  const notice = await readFile(new URL('NOTICE.txt', demo));
  assert.equal(digest(page), 'df35ac8a96e5685316ddda1d7f56ba86061c4ff392583b1acfdd6d606c3c112c');
  assert.equal(digest(notice), 'b3ced7abb8caccf168b8666c524bc730ccc22620121fc3caaa8fba0b7a4b3c0b');
  const html = page.toString();
  const [, policy] = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  const [, style] = html.match(/<style>([\s\S]*?)<\/style>/);
  const [, script] = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.deepEqual(policy.split('; '), [
    "default-src 'none'", "script-src 'sha256-" + digest(script, 'base64') + "'",
    "style-src 'sha256-" + digest(style, 'base64') + "'", 'img-src data:',
    "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
  ]);
});

// Run the standalone page's actual controls without network or storage APIs.
async function openDemo() {
  const page = await readFile(new URL('index.html', demo), 'utf8');
  const options = [];
  const task = {
    selectedIndex: 0,
    add: option => options.push(option),
    get value() { return options[this.selectedIndex].value; },
  };
  const history = {
    children: [],
    get childElementCount() { return this.children.length; },
    replaceChildren() { this.children = []; },
    append(item) { this.children.push(item.children.map(child => child.textContent)); },
  };
  const fields = {
    task, history, reply: { focus() {} }, compare: {}, clear: {}, line: {}, goal: {}, notice: {},
    storyTitle: {}, position: {}, cast: {}, context: {}, speaker: {}, relation: {}, part: {}, earlier: {},
  };
  const rows = [];
  const body = {
    replaceChildren() { rows.length = 0; },
    insertRow() {
      const cells = [];
      rows.push(cells);
      return {
        append: cell => cells.push(cell),
        insertCell() {
          const cell = {};
          cells.push(cell);
          return cell;
        },
      };
    },
  };
  const table = { tBodies: [body] };
  const document = {
    getElementById: id => fields[id],
    querySelector: selector => selector === 'table' ? table : null,
    createElement: () => ({ append(...children) { this.children = children; } }),
  };
  const window = { addEventListener() {} };
  const Option = class {
    constructor(label, value) { this.value = value; }
  };
  const [, script] = page.match(/<script type="module">([\s\S]*?)<\/script>/);
  runInNewContext(script, { document, window, Option });

  function choose(id) {
    task.selectedIndex = options.findIndex(option => option.value === id);
    assert.notEqual(task.selectedIndex, -1);
    task.onchange();
  }

  function submit(reply) {
    fields.reply.value = reply;
    fields.reply.oninput();
    assert.equal(table.hidden, true);
    assert.equal(fields.compare.disabled, false);
    fields.compare.onclick();
    assert.equal(table.hidden, false);
    return rows.map(row => row.map(cell => cell.textContent));
  }
  return { fields, table, options, choose, submit };
}

test('three stories in order, with only the current story’s earlier lines and moves', async () => {
  const { fields, table, options, choose, submit } = await openDemo();
  assert.equal(options.length, 18);
  const stories = [
    ['invitation', '高文中', 'FRIEND'],
    ['shopping', '售货员', 'SHOP ASSISTANT'],
    ['teacher', '常老师', 'TEACHER'],
  ];
  let index = 0;
  for (const [scene, speaker, relation] of stories) {
    const earlier = [];
    for (let i = 1; i <= 6; i++) {
      const id = scene + '-' + i;
      assert.equal(options[index++].value, id);
      choose(id);
      assert.equal(fields.speaker.textContent, speaker);
      assert.equal(fields.relation.textContent, relation);
      assert.equal(fields.earlier.hidden, i === 1);
      assert.deepEqual(fields.history.children, earlier);
      assert.ok(fields.line.textContent && fields.goal.textContent);
      earlier.push([speaker + '：' + fields.line.textContent, 'Your Move · ' + fields.goal.textContent]);
      assert.equal(fields.reply.value, '');
      assert.equal(fields.compare.disabled, true);
      assert.equal(table.hidden, true);
      assert.deepEqual(submit('我想去月球。').map(row => row[0]), ['Baseline', 'Rules', 'Hybrid']);
    }
  }
  fields.clear.onclick();
  assert.equal(fields.reply.value, '');
  assert.equal(table.hidden, true);
});

test('the birthday purchase goes from 100 to 80 and names Li You as the recipient', async () => {
  const { choose, fields, submit } = await openDemo();
  choose('shopping-5');
  assert.deepEqual(fields.history.children.slice(-2).map(pair => pair[0]),
    ['售货员：一百块钱。', '售货员：好，八十块。']);
  assert.equal(fields.line.textContent, '这是给谁买的？');
  assert.equal(fields.goal.textContent, 'Tell the assistant the shirt is for Li You.');
  assert.deepEqual(submit('李友'), [
    ['Baseline', '—', '—', 'pass'],
    ['Rules', 'pass', 'pass', 'pass'],
    ['Hybrid', 'pass', 'pass', 'pass'],
  ]);
});

test('naming a mode of transport answers the question; the move specifically requires a bus', async () => {
  const { choose, submit } = await openDemo();
  choose('invitation-4');
  assert.deepEqual(submit('我坐地铁来。'), [
    ['Baseline', '—', '—', 'hold'],
    ['Rules', 'pass', 'hold', 'hold'],
    ['Hybrid', 'pass', 'hold', 'hold'],
  ]);
  assert.deepEqual(submit('我坐公交车来。'), [
    ['Baseline', '—', '—', 'pass'],
    ['Rules', 'pass', 'pass', 'pass'],
    ['Hybrid', 'pass', 'pass', 'pass'],
  ]);
  assert.deepEqual(submit('我坐公交车或者地铁。'), [
    ['Baseline', '—', '—', 'pass'],
    ['Rules', 'uncertain', 'uncertain', 'uncertain'],
    ['Hybrid', 'uncertain', 'uncertain', 'uncertain'],
  ]);
});
