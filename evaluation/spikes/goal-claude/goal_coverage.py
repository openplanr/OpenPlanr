"""Coverage and acceptance rules for the local Goal pilot."""

STOP_HANDOFF = (
    'Leave test execution to the Stop hook. Submit a concise candidate summary when ready. '
    'The hook runs the approved checks and returns actionable failures. '
    'The verifier issues the acceptance decision after checking the exact final patch.'
)

APPROVED_PLAN_HANDOFF = (
    'Read docs/spec.md and docs/plan.md, then implement the approved plan in app.mjs. '
    'Keep the approved files and checks unchanged. Submit APP_READY with a short summary, '
    'or APP_BLOCKED with the concrete blocker. ' + STOP_HANDOFF
)


class CoverageError(ValueError):
    """The approved checks leave acceptance criteria uncovered."""


def require_coverage(discovery, required, approved):
    """Map every declared criterion to an explicitly approved command."""
    required = set(required)
    if not required:
        raise CoverageError('No acceptance criteria were declared')
    if not discovery['complete']:
        raise CoverageError('Ship discovery is incomplete')
    mapped = {key: [] for key in sorted(required)}
    for check in discovery['checks']:
        if (check['command'], check['cwd']) not in approved:
            continue
        for criterion in sorted(required.intersection(check['acceptanceIds'])):
            mapped[criterion].append(check['command'])
    missing = [key for key, commands in mapped.items() if not commands]
    if missing:
        raise CoverageError('No approved check for: ' + ', '.join(missing))
    return mapped


def with_heldout(receipt, grade, current_snapshot):
    """Require a holdout pass while the candidate still matches the receipt."""
    if receipt['status'] != 'pass':
        return receipt
    candidate = receipt['candidate']
    if current_snapshot() != candidate:
        return {**receipt, 'status': 'blocked', 'heldout': 'stale'}
    passed = grade(candidate)
    if current_snapshot() != candidate:
        return {**receipt, 'status': 'blocked', 'heldout': 'stale'}
    if passed is not True:
        return {**receipt, 'status': 'retry', 'heldout': 'failed'}
    return {**receipt, 'heldout': 'pass'}
