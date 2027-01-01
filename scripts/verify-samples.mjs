import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {URL} from 'node:url';

const root = new URL('../', import.meta.url);

test('each Worker failure stops comparison and reports the reason and CPU exercise', async () => {
  const {targets, monitors} = JSON.parse(await readFile(new URL('samples/compare/project.json', root), 'utf8'));
  const b = targets[0].blocks;
  for (const id of ['reason','hint']) {
    assert.ok(monitors.some(m => m.visible && m.id === id));
    assert.equal(b['reset'+id].inputs.VALUE[1][1], '');
  }
  for (const i of [2,3,4]) {
    const guard = b[b['wait'+i].next];
    assert.equal(guard.opcode, 'control_if');
    assert.equal(guard.next, 'show'+i);
    const compare = b[guard.inputs.CONDITION[1]];
    assert.equal(b[compare.inputs.OPERAND1[1]].inputs.FIELD[1][1], 'state');
    assert.equal(compare.inputs.OPERAND2[1][1], 'failed');
    const why = b[b[guard.inputs.SUBSTACK[1]].next];
    assert.equal(b[why.inputs.VALUE[1]].inputs.FIELD[1][1], 'error');
    const hint = b[why.next];
    assert.match(hint.inputs.VALUE[1][1], /main.*yield/);
    assert.equal(b[hint.next].fields.STOP_OPTION[0], 'this script');
  }
});
