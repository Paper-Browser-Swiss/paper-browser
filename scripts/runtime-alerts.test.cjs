const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { load } = require('js-yaml');

const { jobs } = load(fs.readFileSync(path.resolve(__dirname, '../.github/workflows/runtime.yml'), 'utf8'));

test('only the review and failure jobs use the runtime alert assignee', () => {
  const alerts = Object.keys(jobs).filter(id => jobs[id].steps?.some(step => step.env?.ASSIGNEE));
  assert.deepEqual(alerts, ['review', 'report']);
  for (const id of alerts) {
    const job = jobs[id];
    assert.deepEqual(job.permissions, { issues: 'write' });
    assert.equal(job.steps[0].env.ASSIGNEE, '${{ vars.PAPER_RUNTIME_ASSIGNEE }}');
    assert.match(job.if, /github.event_name == 'schedule' \|\| inputs.mode == 'release'/);
  }
  assert.match(jobs.report.if, /^failure\(\)/);
  assert.match(jobs.review.if, /outputs\.review != ''/);
});

// Exercise the workflow itself with a fake gh command. No GitHub credentials or network access.
for (const [job, title, link] of [
  ['review', 'Review Electron 46 for Paper', 'https://releases.electronjs.org/release/v46.0.2'],
  ['report', 'Paper runtime automation needs attention', 'https://github.com/example/paper/actions/runs/1234'],
]) {
  test(job + ' assigns the maintainer once and only reuses matching bot issues', { skip: process.platform !== 'linux' }, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-alert-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const log = path.join(dir, 'calls');
    const bot = { number: 17, title, user: { login: 'github-actions[bot]' }, assignees: [{ login: 'owner' }] };
    const unassigned = { ...bot, assignees: [{ login: 'another' }] };
    const fake = [
      'gh() {',
      '  printf "%s\\n" "$*" >> "$LOG"',
      '  case "$2" in',
      '    --paginate) echo "$PAGES" ;;',
      '    repos/example/paper/issues) echo "$CREATED" ;;',
      '    repos/example/paper/issues/17/assignees) echo "$UPDATED" ;;',
      '    *) return 2 ;;',
      '  esac',
      '}',
    ].join('\n');
    function run(existing, created = bot, updated = bot) {
      fs.writeFileSync(log, '');
      const result = spawnSync('bash', ['-c', fake + '\n' + jobs[job].steps[0].run], {
        encoding: 'utf8', cwd: dir, env: {
          PATH: process.env.PATH, LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
          GITHUB_JOB: job, GITHUB_REPOSITORY: 'example/paper', GITHUB_RUN_ID: '1234',
          ASSIGNEE: 'owner', NEXT: '46.0.2', LOG: log, PAGES: JSON.stringify([[], existing]),
          CREATED: JSON.stringify(created), UPDATED: JSON.stringify(updated),
        },
      });
      return { result, calls: fs.readFileSync(log, 'utf8').trim().split('\n') };
    }
    const fresh = run([{ ...bot, user: { login: 'other' } }, { ...bot, pull_request: {} }, { ...bot, title: 'other' }]);
    assert.equal(fresh.result.status, 0, fresh.result.stderr);
    assert.equal(fresh.calls.length, 2);
    assert.ok(fresh.calls[1].includes('title=' + title) && fresh.calls[1].includes(link));
    assert.ok(fresh.calls[1].includes('assignees[]=owner'));
    const repeated = run([bot]);
    assert.equal(repeated.result.status, 0);
    assert.equal(repeated.calls.length, 1);
    const existing = run([unassigned]);
    assert.equal(existing.result.status, 0);
    assert.equal(existing.calls[1], 'api repos/example/paper/issues/17/assignees -f assignees[]=owner');
    assert.notEqual(run([], unassigned, unassigned).result.status, 0);
  });
}
