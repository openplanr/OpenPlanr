// Loaded into every Node.js process of a verify:pr gate through NODE_OPTIONS. It makes node --test,
// Vitest and Playwright each write a machine-readable report beside their normal output.
// The file exists from the start of a run, so a runner that crashes leaves an unreadable report.
const { mkdirSync, realpathSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const directory = process.env.VERIFY_PR_REPORTS;

function startReport(runner) {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${runner}-${process.pid}-${process.hrtime.bigint()}.json`);
  writeFileSync(path, '', { flag: 'wx' });
  // Tests start runners of their own; those must behave as they do without verify:pr.
  delete process.env.VERIFY_PR_REPORTS;
  process.env.NODE_OPTIONS = (process.env.NODE_OPTIONS ?? '')
    .replace(process.env.VERIFY_PR_NODE_OPTIONS, '')
    .trim();
  delete process.env.VERIFY_PR_NODE_OPTIONS;
  if (!process.env.NODE_OPTIONS) delete process.env.NODE_OPTIONS;
  return path;
}

let nodeReport;
if (directory && process.execArgv.includes('--test')) nodeReport = startReport('node');
else if (directory && process.argv[1]) {
  let entry = '';
  try {
    entry = realpathSync(process.argv[1]);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (/\/node_modules\/vitest\/vitest\.mjs$/u.test(entry))
    process.argv.push(
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${startReport('vitest')}`,
    );
  else if (
    /\/node_modules\/(?:@playwright\/test|playwright)\/cli\.js$/u.test(entry) &&
    process.argv[2] === 'test'
  ) {
    process.env.PLAYWRIGHT_JSON_OUTPUT_FILE = startReport('playwright');
    process.argv.push('--reporter=line,json');
  }
}

function describe({ data, type }, titles) {
  const skipped = data.skip !== undefined || data.todo !== undefined;
  const status = type === 'test:pass' ? 'passed' : 'failed';
  // A suite can fail without a failed test, when its hook throws.
  if (data.details.type === 'suite' && !skipped && status === 'passed') return [];
  const title = [...titles.slice(0, data.nesting), data.name].join(' › ');
  return [{ file: data.file, title, status: skipped ? 'skipped' : status }];
}

/** A node:test reporter that records each finished test with its file and full title. */
module.exports = async function* record(source) {
  const titles = [];
  const tests = [];
  for await (const event of source) {
    if (event.type === 'test:start')
      titles.splice(event.data.nesting, titles.length, event.data.name);
    if (event.type === 'test:pass' || event.type === 'test:fail')
      tests.push(...describe(event, titles));
  }
  if (nodeReport) writeFileSync(nodeReport, JSON.stringify({ tests }));
  yield '';
};
