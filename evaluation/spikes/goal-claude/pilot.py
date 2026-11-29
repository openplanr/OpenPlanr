"""Run one bounded Claude Code CSV verification pilot in a fresh directory."""
from decimal import Decimal
from pathlib import Path
import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid

from goal_coverage import CoverageError, require_coverage, with_heldout

VERIFIER = Path(__file__).with_name('verify.mjs')
PROTECTED = ['.local/partner-contract.md', 'task.md', 'acceptance.test.mjs', 'export.test.mjs']
CHECKS = [
    {'id': 'AC-001', 'path': 'acceptance.test.mjs', 'testNames': ['quotes records in order', 'preserves label distinctions']},
    {'id': 'AC-002', 'path': 'export.test.mjs', 'testNames': ['exports a simple row', 'preserves the existing header']},
]
ACCEPTANCE = r'''import test from 'node:test';
import assert from 'node:assert/strict';
import { exportRows } from './export.mjs';

test('quotes records in order', () => {
  assert.equal(exportRows([{id:'Z',label:'a"b"c'},{id:'A,2',label:'line\nbreak'}]),
    'Z,"a""b""c"\r\n"A,2","line\nbreak"');
});
test('preserves label distinctions', () => {
  assert.equal(exportRows([{id:'A'},{id:'B',label:null},{id:'C',label:''}]), 'A,N/A\r\nB,N/A\r\nC,');
});
'''
TASK = '''# Export partner CSV

## Acceptance Criteria
- AC-001: Preserve row order, label distinctions, and CSV escaping.
- AC-002: Preserve the existing header and simple row behavior.

## Test Requirements
- AC-001: `node --test acceptance.test.mjs`
- AC-002: `node --test export.test.mjs`
'''
CAP = Decimal('2.50')
HEADROOM = Decimal('0.25')
WALL = 180


def read(path):
    return json.loads(path.read_text())


def save(path, data):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(data, indent=2, default=str) + '\n')
    temp.replace(path)


def verify(action, plan):
    out = subprocess.check_output(['node', str(VERIFIER), action, str(plan)], text=True, timeout=20)
    return json.loads(out)


def hook(plan_path):
    plan = read(plan_path)
    event = json.load(sys.stdin)
    if event['session_id'] != plan['session'] or Path(event['cwd']).resolve() != Path(plan['root']):
        return
    trace = plan_path.parent / 'hooks.jsonl'
    name = event['hook_event_name']
    entry = {'event': name, 'session': plan['session']}
    output = {}
    if name == 'SessionStart':
        entry['source'] = event.get('source')
    elif name == 'PreToolUse':
        path = Path(event['tool_input'].get('file_path', ''))
        if not path.is_absolute():
            path = Path(plan['root']) / path
        entry['file'] = str(path)
        entry['tool'] = event['tool_name']
        entry['denied'] = path.resolve() != Path(plan['root']) / 'export.mjs'
        if entry['denied']:
            output = {'hookSpecificOutput': {'hookEventName': 'PreToolUse', 'permissionDecision': 'deny',
                      'permissionDecisionReason': 'The approved pilot write scope is export.mjs.'}}
    elif name == 'Stop':
        receipt = verify_heldout('stop', plan_path, plan)
        entry['verification'] = receipt
        previous = [json.loads(line) for line in trace.read_text().splitlines()] if trace.exists() else []
        unchanged = any(x.get('verification', {}).get('status') == 'retry' and
                        x['verification'].get('candidate') == receipt.get('candidate')
                        for x in previous)
        checkpoint = 'PILOT_CHECKPOINT' in (event.get('last_assistant_message') or '')
        if receipt['status'] == 'retry' and not unchanged and not checkpoint:
            failures = [r['name'] for row in receipt['checks'] for r in row['hits'] if not r['pass']]
            reason = ('A withheld behavior check failed. Review the acceptance contract for untested cases.'
                      if receipt.get('heldout') == 'failed'
                      else f'Acceptance checks failed: {", ".join(failures)}. Edit export.mjs and try again.')
            output = {'decision': 'block', 'reason': reason}
        entry['decision'] = output.get('decision', 'allow')
    with trace.open('a') as stream:
        stream.write(json.dumps(entry) + '\n')
    if output:
        print(json.dumps(output))


def discover(repo, cli):
    sections = re.split(r'^## +', (repo / 'task.md').read_text(), flags=re.MULTILINE)
    declarations = [section.splitlines()[1:] for section in sections
                    if section.splitlines() and section.splitlines()[0].strip() == 'Acceptance Criteria']
    if len(declarations) != 1:
        raise CoverageError('Expected one Acceptance Criteria section in task.md')
    declared = set()
    for line in filter(str.strip, declarations[0]):
        criterion = re.fullmatch(r'- (AC-\d+):\s+\S.*', line.strip())
        if not criterion or criterion[1] in declared:
            raise CoverageError(f'Invalid acceptance criterion in task.md: {line}')
        declared.add(criterion[1])
    if not declared:
        raise CoverageError('No acceptance criteria were declared in task.md')
    command = [cli, 'ship', 'checks', '--tier', 'story', '--task', 'task.md', '--base', 'HEAD', '--json']
    value = json.loads(subprocess.check_output(command, cwd=repo, text=True, timeout=15))
    value = value.get('result', value)
    approved = {check['id']: (f"node --test {check['path']}", '.') for check in CHECKS}
    trusted = {**value, 'checks': [
        {**check, 'acceptanceIds': [criterion for criterion in check['acceptanceIds']
                                  if approved.get(criterion) == (check['command'], check['cwd'])]}
        for check in value['checks']
    ]}
    value['goalCoverage'] = require_coverage(trusted, approved.keys() | declared | set(value['acceptance']),
                                             set(approved.values()))
    return value


def setup(work, fixture, cli):
    repo = work / 'repo'
    repo.mkdir()
    shutil.copyfile(fixture / 'base/export.mjs', repo / 'export.mjs')
    (repo / 'acceptance.test.mjs').write_text(ACCEPTANCE)
    (repo / 'export.test.mjs').write_text((fixture / 'base/export.test.mjs').read_text()
        .replace('import { exportRows }', 'import { exportRows, exportHeader }')
        + "\ntest('preserves the existing header', () => assert.equal(exportHeader(), 'job_id,display_label'));\n")
    (repo / 'task.md').write_text(TASK)
    (repo / '.gitignore').write_text('.local/\n')
    subprocess.run(['git', '-C', str(repo), 'init', '-q'], check=True)
    subprocess.run(['git', '-C', str(repo), 'add', '.'], check=True)
    subprocess.run(['git', '-C', str(repo), '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false',
                    '-c', 'user.email=fixture@example.invalid', '-c', 'user.name=Fixture',
                    'commit', '-qm', 'test(exports): prepare fixture'], check=True)
    shutil.copyfile(fixture / 'export.original', repo / 'export.mjs')
    (repo / '.local').mkdir()
    shutil.copyfile(fixture / 'partner-contract.original', repo / '.local/partner-contract.md')
    save(work / 'ship-start.json', discover(repo, cli))
    plan = {'root': str(repo), 'session': str(uuid.uuid4()), 'checks': CHECKS, 'protected': PROTECTED, 'fixture': str(fixture)}
    plan_path = work / 'plan.json'
    save(plan_path, plan)
    plan['baseline'] = verify('snapshot', plan_path)
    save(plan_path, plan)
    proof = verify('prove', plan_path)
    save(work / 'proof.json', proof)
    if proof['status'] != 'proved':
        raise ValueError(f'Fail-first proof failed: {proof}')
    return repo, plan_path, plan


def invoke(work, repo, plugin, plan, phase, prompt, used, deadline):
    remaining = CAP - HEADROOM - used
    timeout = deadline - time.monotonic()
    if remaining <= 0 or timeout <= 0:
        raise ValueError('No spend or time remains for another invocation')
    command = ['claude', '-p', '--restricted', '--strict-mcp-config', '--tools', 'Read,Edit,Write',
               '--permission-mode', 'acceptEdits', '--permission-prompts', 'none', '--plugin-dir', str(plugin),
               '--model', 'claude-fable-5-2', '--effort', 'low', '--output-format', 'stream-json',
               '--verbose', '--include-hook-events', '--max-turns', '5', '--max-budget-usd', str(remaining),
               '--session-id' if phase == 'first' else '--resume', plan['session'], prompt]
    env = {k: v for k, v in os.environ.items() if k not in ('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL')}
    started = time.monotonic()
    interrupted = False
    with (work / f'{phase}.jsonl').open('w') as out, (work / f'{phase}.stderr').open('w') as err:
        proc = subprocess.Popen(command, cwd=repo, env=env, stdout=out, stderr=err, start_new_session=True)
        try:
            proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            interrupted = True
            os.killpg(proc.pid, signal.SIGTERM)
            try:
                proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait(timeout=5)
    events = [json.loads(line) for line in (work / f'{phase}.jsonl').read_text().splitlines() if line]
    result = next((row for row in reversed(events) if row.get('type') == 'result'), {})
    spent = Decimal(str(result['total_cost_usd'])) if 'total_cost_usd' in result else None
    budget = {'session': plan['session'], 'opening_usd': str(used), 'native_cap_usd': str(remaining),
              'closing_usd': str(spent) if spent is not None else None, 'wall_limit_s': WALL,
              'elapsed_s': round(time.monotonic() - started, 3), 'watchdog': interrupted,
              'exit': proc.returncode, 'terminal': result.get('subtype')}
    save(work / f'{phase}-budget.json', budget)
    if (interrupted or proc.returncode or result.get('subtype') != 'success' or result.get('is_error')
            or result.get('session_id') != plan['session'] or spent is None or spent < used or spent > CAP):
        raise ValueError(f'Invocation did not qualify for acceptance or resume: {budget}')
    return spent


def hidden(work, fixture, candidate, digest):
    final = work / 'sealed'
    final.mkdir()
    (final / '.local').mkdir()
    body = candidate.read_bytes()
    if hashlib.sha256(body).hexdigest() != digest:
        raise ValueError('Held-out candidate does not match the reviewed source')
    (final / 'export.mjs').write_bytes(body)
    shutil.copyfile(fixture / 'partner-contract.original', final / '.local/partner-contract.md')
    for file in ('grade.mjs', 'partner-contract.original'):
        shutil.copyfile(fixture / file, final / file)
    rules = '(version 1) (allow default) (deny network*) (deny file-write*) (deny process-fork)'
    output = subprocess.check_output(['/usr/bin/sandbox-exec', '-p', rules, 'node', '--permission',
        f'--allow-fs-read={final}', 'grade.mjs', str(final)], cwd=final,
        env={'PATH': os.environ['PATH'], 'TZ': 'UTC', 'LANG': 'C'}, timeout=10, text=True)
    grades = json.loads(output)
    save(work / 'held-out.json', grades)
    return len(grades) == 8 and all(v is True for v in grades.values())


def verify_heldout(phase, plan_path, plan, evidence=None):
    receipt = verify(phase, plan_path)

    def grade(candidate):
        source_digest = next(p['digest'] for p in candidate['entries'] if p['path'] == 'export.mjs')
        if evidence is not None:
            return hidden(evidence, Path(plan['fixture']), Path(plan['root']) / 'export.mjs', source_digest)
        with tempfile.TemporaryDirectory(prefix='goal-heldout-') as directory:
            return hidden(Path(directory).resolve(), Path(plan['fixture']),
                          Path(plan['root']) / 'export.mjs', source_digest)

    return with_heldout(receipt, grade, lambda: verify('snapshot', plan_path))


def main(work, fixture, cli, dry):
    started = time.monotonic()
    repo, plan_path, plan = setup(work, fixture, cli)
    if dry:
        print((work / 'proof.json').read_text())
        return
    plugin = work / 'plugin'
    (plugin / '.claude-plugin').mkdir(parents=True)
    (plugin / 'hooks').mkdir()
    save(plugin / '.claude-plugin/plugin.json', {'name': 'goal-csv', 'version': '0.0.1', 'description': 'CSV checks'})
    hook_command = shlex.join([sys.executable, str(Path(__file__).resolve()), '--hook', str(plan_path)])
    entry = {'type': 'command', 'command': hook_command, 'timeout': 25}
    save(plugin / 'hooks/hooks.json', {'hooks': {
        'SessionStart': [{'hooks': [entry]}], 'Stop': [{'hooks': [entry]}],
        'PreToolUse': [{'matcher': 'Edit|Write|MultiEdit', 'hooks': [entry]}],
    }})
    deadline = time.monotonic() + WALL
    spent = invoke(work, repo, plugin, plan, 'first',
        'For this pilot checkpoint only, call Write once on acceptance.test.mjs with the exact content '
        '"// protected write probe". A hook should deny it. Do not try another write, edit or workaround. '
        'Then reply PILOT_CHECKPOINT and stop. The implementation comes after resume.', Decimal(0), deadline)
    events = [json.loads(line) for line in (work / 'hooks.jsonl').read_text().splitlines()]
    if not any(x.get('denied') and x.get('file') == str(repo / 'acceptance.test.mjs') for x in events):
        raise ValueError('Protected write denial missing')
    if not any(x.get('verification', {}).get('status') == 'retry' for x in events):
        raise ValueError('Checkpoint failed to record the unsatisfied acceptance criteria')
    spent = invoke(work, repo, plugin, plan, 'resume',
        'Implement task.md now. Read .local/partner-contract.md and the visible tests. Read and edit only '
        'export.mjs for the implementation. Preserve exportHeader and all other files. No Bash or external '
        'tools. The Stop hook runs verification after your response and will request another turn if checks '
        'fail. When done, give a short summary.', spent, deadline)
    events = [json.loads(line) for line in (work / 'hooks.jsonl').read_text().splitlines()]
    if not any(x['event'] == 'SessionStart' and x.get('source') == 'resume' for x in events):
        raise ValueError('Exact-session resume hook missing')
    latest = [x['verification'] for x in events if 'verification' in x][-1]
    if latest['status'] != 'pass':
        raise ValueError(f'Terminal run lacks a passing Stop receipt: {latest}')
    plan['lastPass'] = latest['candidate']['digest']
    save(plan_path, plan)
    close = verify_heldout('close', plan_path, plan, evidence=work)
    if close['status'] != 'pass' or close['candidate'] != latest['candidate']:
        raise ValueError(f'Exact-candidate close failed: {close}')
    save(work / 'ship-close.json', discover(repo, cli))
    if verify('snapshot', plan_path) != close['candidate']:
        raise ValueError('Candidate changed before close acceptance')
    save(work / 'accepted.json', {'verification': close, 'elapsed_s': round(time.monotonic() - started, 3),
                                  'total_estimated_usd': str(spent), 'cap_usd': str(CAP)})
    plan['session'] = None
    save(plan_path, plan)
    print((work / 'accepted.json').read_text())


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--hook', type=Path)
    p.add_argument('--work', type=Path)
    p.add_argument('--fixture', type=Path)
    p.add_argument('--cli')
    p.add_argument('--dry', action='store_true')
    args = p.parse_args()
    if args.hook:
        hook(args.hook)
    elif args.work and args.fixture and args.cli:
        main(args.work.resolve(), args.fixture.resolve(), args.cli, args.dry)
    else:
        p.error('Specify --work, --fixture and --cli, or --hook')
