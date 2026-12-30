import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Run the standalone page's actual controls without network or storage APIs.
async function openDemo() {
  const page = await readFile(new URL('../docs/assessment/demo/index.html', import.meta.url), 'utf8');
  const options = [];
  const task = {
    selectedIndex: 0,
    add: option => options.push(option),
    get value() { return options[this.selectedIndex].value; },
  };
  const fields = { task, reply: { focus() {} }, compare: {}, clear: {}, line: {}, goal: {}, notice: {} };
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
    createElement: () => ({}),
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

test('three scenes of six turns each accept new input and clear the previous turn', async () => {
  const { fields, table, options, choose, submit } = await openDemo();
  assert.equal(options.length, 18);
  for (const scene of ['invitation', 'shopping', 'teacher']) {
    for (let i = 1; i <= 6; i++) {
      choose(scene + '-' + i);
      assert.ok(fields.line.textContent && fields.goal.textContent);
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
