const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { load } = require('js-yaml');
const { confirmStartup } = require('../src/end-of-support.cjs');

test('every launch requires explicit consent, even after a previous confirmation', async () => {
  const calls = [];
  const showMessageBox = async options => ({ response: calls.push(options) === 1 ? 1 : 0 });
  assert.equal(await confirmStartup({ showMessageBox }, 'en'), true);
  assert.equal(await confirmStartup({ showMessageBox }, 'en'), false);
  assert.equal(calls.length, 2);
  for (const options of calls) {
    assert.match(options.message, /no longer maintained/);
    assert.match(options.detail, /no longer receive security updates/);
    assert.deepEqual(options.buttons, ['Exit', 'Open anyway']);
    assert.equal(options.defaultId, 0);
    assert.equal(options.cancelId, 0);
    assert.equal(options.checkboxLabel, undefined);
  }
});

test('German warning is translated and unexpected responses do not open the browser', async () => {
  const showMessageBox = async options => {
    assert.match(options.message, /nicht mehr gepflegt/);
    assert.match(options.detail, /keine Sicherheitsupdates/);
    assert.deepEqual(options.buttons, ['Beenden', 'Trotzdem öffnen']);
    return { response: -1 };
  };
  assert.equal(await confirmStartup({ showMessageBox }, 'de'), false);
});

test('runtime checks are manual and release triggers are limited to the two approved builds', () => {
  const workflow = name => load(readFileSync(resolve(__dirname, '../.github/workflows/' + name + '.yml'), 'utf8'));
  const runtime = workflow('runtime');
  assert.deepEqual(Object.keys(runtime.on), ['workflow_dispatch']);
  assert.deepEqual(runtime.on.workflow_dispatch.inputs.mode.options, ['check']);
  assert.match(runtime.jobs.plan.if, /inputs.mode == 'check'/);
  const desktop = workflow('desktop');
  assert.match(desktop.jobs['three-platform-release'].if, /github.event.before == 'dc5c2f61c0dd90eb46a60ef49fb71465334ac380'/);
  assert.deepEqual(desktop.on.push.tags, ['v0.4.122-beta.153']);
  assert.match(desktop.jobs['final-release'].if, /refs\/tags\/v0\.4\.122-beta\.153/);
});
