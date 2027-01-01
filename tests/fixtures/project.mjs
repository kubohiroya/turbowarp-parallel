/** Writes project.json from nested blocks. */
const ID = {parallel: 'kubohiroyaparallel', values: 'kubohiroyanamedvalues', events: 'kubohiroyaevents', functions: 'kubohiroyanamedfunctions', arrays: 'kubohiroyaarrays'};
export const extensionIds = ID;

/** An input is text, a block, or a list of blocks for a branch. A field is the text of a menu or `[text, id]`. */
export const block = (opcode, inputs = {}, fields = {}, extra = {}) => ({opcode, inputs, fields, ...extra});
const menu = (owner, name, value) => ({shadow: block(`${owner}_menu_${name}`, {}, {[name]: value})});

/** `[[hat, ...blocks], ...]` as the `blocks` of a target. */
export function scripts(...all) {
  const blocks = {};
  const add = ({opcode, inputs, fields, mutation}, parent, shadow = false) => {
    const id = `b${Object.keys(blocks).length + 1}`;
    const made = blocks[id] = {opcode, next: null, parent, inputs: {}, fields: {}, shadow, topLevel: parent === null};
    if (mutation) made.mutation = {tagName: 'mutation', children: [], ...mutation};
    for (const [name, value] of Object.entries(fields)) made.fields[name] = Array.isArray(value) ? value : [value, null];
    for (const [name, value] of Object.entries(inputs)) {
      if (Array.isArray(value)) made.inputs[name] = [2, addAll(value, id)];
      else if (value?.shadow) made.inputs[name] = [1, add(value.shadow, id, true)];
      else if (value?.broadcast) made.inputs[name] = [1, [11, value.broadcast, value.broadcast]];
      else if (value?.opcode) {
        const boolean = /^(operator_(equals|lt|gt|and|or|not))$/.test(value.opcode);
        made.inputs[name] = boolean ? [2, add(value, id)] : [3, add(value, id), [10, '']];
      } else made.inputs[name] = [1, [10, String(value)]];
    }
    return id;
  };
  const addAll = (list, parent) => {
    let first = null, last = parent;
    for (const item of list) {
      const id = add(item, last);
      if (first) blocks[last].next = id;
      first ??= id;
      last = id;
    }
    return first;
  };
  all.forEach((script, index) => Object.assign(blocks[addAll(script, null)], {x: 40, y: 40 + 420 * index}));
  return blocks;
}

const own = (opcode) => (inputs, fields) => block(`${ID.parallel}_${opcode}`, inputs, fields);
export const flag = block('event_whenflagclicked');
export const arrives = (event) => block(`${ID.events}_whenReceived`, {}, {EVENT: event, N: '1'});
export const scope = (variables, body) => {
  const names = Object.keys(variables);
  return block(`${ID.values}_scope`, {...Object.fromEntries(names.map((name, at) => [`v${at + 1}`, variables[name]])), SUBSTACK: body}, {},
    {mutation: {ids: JSON.stringify(names.map((_, at) => `v${at + 1}`)), names: JSON.stringify(names)}});
};
export const scopeVariable = (name) => block(`${ID.values}_scopeVariable`, {}, {NAME: name});
export const start = (task, data, event) =>
  own('startTask')({TASK: menu(ID.parallel, 'tasks', task), DATA: JSON.stringify(data), EVENT: menu(ID.parallel, 'taskEvents', event)});
export const promise = (task, data) => own('promiseTask')({TASK: menu(ID.parallel, 'tasks', task), DATA: JSON.stringify(data)});
export const pass = (array, mode) => own('passArray')({ARRAY: array}, {MODE: mode});
export const lastTask = own('lastTask')();
export const taskInfo = (task, info) => own('taskInfo')({TASK: task}, {INFO: info});
export const taskArray = (task, name) => own('taskArray')({TASK: task, NAME: name});
export const waitTask = (task) => own('waitTask')({TASK: task});
export const notice = (info) => own('notice')({}, {INFO: info});
export const noticeData = (name) => own('noticeData')({NAME: name});
export const noticeArray = (name) => own('noticeArray')({NAME: name});

// TurboWarp Arrays
const array = (opcode) => (inputs, fields) => block(`${ID.arrays}_${opcode}`, inputs, fields);
export const makeArray = (numbers, type) => array('fromJson')({NUMBERS: JSON.stringify(numbers), TYPE: menu(ID.arrays, 'types', type)});
export const arrayItem = (from, index) => array('item')({ARRAY: from, INDEX: index});
export const arrayAt = (from, row, column) => array('at')({ARRAY: from, ROW: row, COLUMN: column});
export const arrayInfo = (from, info) => array('info')({ARRAY: from}, {INFO: info});
export const copyArray = (from) => array('copy')({ARRAY: from});
export const deleteArray = (from) => array('remove')({ARRAY: from});
export const showPicture = (picture, top) => array('show')({PICTURE: picture, TOP: top});
export const wear = (picture) => array('wear')({PICTURE: picture});
export const costumePicture = (name, width) => array('costume')({COSTUME: menu(ID.arrays, 'costumes', name), WIDTH: width});
export const lastArrayError = array('lastError')();

export const lastError = own('lastTaskError')();

export const variable = (name) => block('data_variable', {}, {VARIABLE: [name, name]});
export const set = (name, value) => block('data_setvariableto', {VALUE: value}, {VARIABLE: [name, name]});
export const log = (value) => block('data_addtolist', {ITEM: value}, {LIST: ['log', 'log']});
export const when = (kind, body) => block('control_if',
  {CONDITION: block('operator_equals', {OPERAND1: notice('kind'), OPERAND2: kind}), SUBSTACK: body});
export const wait = (seconds) => block('control_wait', {DURATION: seconds});

/** Without `sprites` everything is on the stage. */
export function project({blocks, variables = [], lists = [], events = [], broadcasts = [], costumes, monitors = [], sprites = []}) {
  const common = {comments: {}, currentCostume: 0, sounds: [], volume: 100};
  return {
    targets: [{
      isStage: true, name: 'Stage', variables: Object.fromEntries(variables.map((name) => [name, [name, '']])),
      lists: Object.fromEntries(lists.map((name) => [name, [name, []]])), broadcasts: Object.fromEntries(broadcasts.map((name) => [name, name])), blocks,
      ...common, costumes, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null,
      extensionStorage: {[ID.values]: {version: 1, definitions: events.map((name) =>
        ({id: `event-${name}`, kind: 'symbol', name, scope: 'sprite', use: 'event'}))}}
    }, ...sprites.map(({x = 0, y = 0, ...sprite}, index) => ({
      isStage: false, variables: {}, lists: {}, broadcasts: {}, ...common, layerOrder: index + 1, visible: true, x, y, size: 100, direction: 90,
      draggable: false, rotationStyle: 'all around', ...sprite
    }))],
    monitors, extensions: [], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'TurboWarp Plus sample projects'}
  };
}
export const eventValue = (name) => `event-${name}:${name}`;
