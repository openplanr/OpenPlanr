import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import {
  isPathInside,
  resolvePipelineCandidateSourceRoot,
} from '../scripts/release-package-input.mjs';

const cliRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoot = resolve(cliRoot, '..', '..');
const workflowRoot = join(workspaceRoot, '.github', 'workflows');
const releaseProofWorkflow = readFileSync(join(workflowRoot, 'release-proof.yml'), 'utf8');
const publishPackagesWorkflow = readFileSync(join(workflowRoot, 'publish-packages.yml'), 'utf8');
const publishArchives = readFileSync(
  join(workflowRoot, '..', '..', 'scripts', 'release-train', 'publish-archives.mjs'),
  'utf8',
);
const publishIfNeeded = readFileSync(join(cliRoot, 'scripts', 'publish-if-needed.mjs'), 'utf8');
const releaseArtifactVerifier = readFileSync(
  join(cliRoot, 'scripts', 'verify-release-artifact.mjs'),
  'utf8',
);
const releaseJourneyVerifier = readFileSync(
  join(cliRoot, 'scripts', 'verify-release-journey.mjs'),
  'utf8',
);
const releasePackageInput = readFileSync(
  join(cliRoot, 'scripts', 'release-package-input.mjs'),
  'utf8',
);
const packedWorkspaceVerifier = readFileSync(
  join(workspaceRoot, 'scripts', 'verify-packed-workspace.mjs'),
  'utf8',
);
const strictPackedWorkspaceVerifier = readFileSync(
  join(workspaceRoot, 'scripts', 'verify-packed-workspace-strict.mjs'),
  'utf8',
);
const bundledOperateVerifier = readFileSync(
  join(cliRoot, 'src', 'services', 'operate', 'pinned-legacy-replay-runner.ts'),
  'utf8',
);
const operationsRegistration = readFileSync(
  join(cliRoot, 'src', 'cli', 'commands', 'groups', 'operations.ts'),
  'utf8',
);
const packagedGuides = [
  readFileSync(join(cliRoot, 'README.md'), 'utf8'),
  readFileSync(join(cliRoot, 'docs', 'CLI.md'), 'utf8'),
  readFileSync(join(cliRoot, 'docs', 'TROUBLESHOOTING.md'), 'utf8'),
];
const packageScripts = (
  JSON.parse(readFileSync(join(cliRoot, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  }
).scripts;
const workspaceScripts = (
  JSON.parse(readFileSync(join(workspaceRoot, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  }
).scripts;
const packageManifest = JSON.parse(readFileSync(join(cliRoot, 'package.json'), 'utf8')) as {
  exports: Record<string, unknown>;
  files: string[];
};

describe('root release proof and public package artifacts', () => {
  it('keeps the consolidation release proof manual, read-only, and publication-free', () => {
    expect(releaseProofWorkflow).toContain('workflow_dispatch: {}');
    expect(releaseProofWorkflow).toContain('contents: read');
    expect(releaseProofWorkflow).not.toMatch(/^\s{2}(?:push|release|schedule):/mu);
    for (const forbidden of [
      'NPM_TOKEN',
      'NODE_AUTH_TOKEN',
      'npm publish',
      'npm run release',
      'changesets/action',
      'gh release',
      'id-token: write',
    ]) {
      expect(releaseProofWorkflow).not.toContain(forbidden);
    }
  });

  it('runs the root verification graph against all supported Node lines', () => {
    expect(releaseProofWorkflow).toContain('node: [22, 24]');
    expect(releaseProofWorkflow).toContain(
      'npm exec --workspace=@openplanr/protocol -- playwright install --with-deps chromium',
    );
    expect(releaseProofWorkflow).toContain('run: npm ci');
    expect(releaseProofWorkflow).toContain('run: npm run verify');
    expect(workspaceScripts.verify).toContain('npm run verify:packed:strict');
    expect(workspaceScripts['verify:packed:strict']).toBe(
      'node scripts/verify-packed-workspace-strict.mjs',
    );
    expect(strictPackedWorkspaceVerifier).toContain(
      'packages/pipeline/scripts/ecosystem-conformance.mjs',
    );
    expect(strictPackedWorkspaceVerifier).toContain("'--strict'");
    expect(strictPackedWorkspaceVerifier).not.toMatch(/(?:execSync|shell:\s*true|>\s*\/tmp)/u);
    expect(packageScripts['verify:release-artifact']).toBe(
      'node scripts/verify-release-artifact.mjs',
    );
    expect(packageScripts.prepack).toBe('npm run build');
  });

  it('publishes reviewed archives idempotently and rejects same-version byte conflicts', () => {
    expect(publishPackagesWorkflow).toContain('environment: npm-release');
    expect(publishPackagesWorkflow).toContain(
      'node scripts/release-train/publish-archives.mjs --bundles release --tag "$RELEASE_TAG" --commit "$RELEASE_COMMIT"',
    );
    expect(publishPackagesWorkflow).toContain(
      'node scripts/release-train/verified-commit.mjs --repo "$GITHUB_REPOSITORY" --commit "$RELEASE_COMMIT"',
    );
    expect(publishPackagesWorkflow).not.toContain('npm publish');
    expect(publishArchives).toContain("'dist.integrity'");
    expect(publishArchives).toContain('candidateIntegrity');
    expect(publishArchives).toContain("return 'identical'");
    expect(publishArchives).toContain('already exists with different bytes');
    expect(publishArchives).toContain(
      'publish succeeded but npm did not expose the reviewed bytes',
    );
    expect(publishArchives).toContain('await waitForDependency(dependency, version)');
    expect(publishArchives).toContain(
      "['publish', archive, '--ignore-scripts', '--access', 'public', '--provenance', '--tag', tag]",
    );
    expect(publishArchives).not.toContain("execFileSync('npm', ['publish'");
    expect(publishIfNeeded).toContain("['pack', '--json', '--ignore-scripts'");
    expect(publishIfNeeded).toContain("['publish', candidate.archive, '--ignore-scripts'");
    expect(publishIfNeeded).toContain('await reconcilePublication(publish.status)');
    expect(publishIfNeeded).toContain(
      'publish succeeded but npm did not expose the reviewed bytes',
    );
    expect(publishIfNeeded).toContain('rmSync(candidate.destination');
    expect(publishIfNeeded).not.toContain("spawnSync('npm', ['publish']");
  });

  it('hands the guarded Claude plugin digest from verify to the marketplace job', () => {
    type Step = { id?: string; run?: string; env?: Record<string, string> };
    const { jobs } = YAML.parse(publishPackagesWorkflow) as {
      jobs: Record<string, { needs: string[]; outputs?: Record<string, string>; steps: Step[] }>;
    };
    const bundles = jobs.verify.steps.find((step) => step.id === 'bundles');
    const project = jobs.marketplace.steps.find((step) =>
      step.run?.includes('publish-marketplace.mjs'),
    );

    expect(bundles?.run).toContain('prepare-bundles.mjs');
    expect(bundles?.run).toContain('--github-output');
    expect(jobs.verify.outputs?.plugin_sha256).toBe('${{ steps.bundles.outputs.plugin_sha256 }}');
    expect(jobs.marketplace.needs).toContain('verify');
    expect(project?.env?.PLUGIN_SHA256).toBe('${{ needs.verify.outputs.plugin_sha256 }}');
    expect(project?.run).toContain('--sha256 "$PLUGIN_SHA256"');
  });

  describe('publication of a pushed commit', () => {
    type Step = Record<string, unknown> & { run?: string; env?: Record<string, string> };
    type Job = {
      if?: string;
      needs?: string | string[];
      environment?: string;
      permissions?: Record<string, string>;
      env?: Record<string, string>;
      steps: Step[];
    };
    const workflow = YAML.parse(publishPackagesWorkflow) as {
      on: Record<string, unknown>;
      permissions: Record<string, string>;
      concurrency: Record<string, unknown>;
      env?: Record<string, string>;
      jobs: Record<string, Job>;
    };
    const { plan, verify, publish, marketplace } = workflow.jobs;

    it('starts only on a push to main or by hand, for the pushed commit', () => {
      expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch']);
      expect(workflow.on.push).toEqual({ branches: ['main'] });
      expect(plan.steps[0].with).toEqual({
        ref: '${{ github.sha }}',
        'persist-credentials': false,
      });
    });

    it('plans only in this repository and while publishing is switched on', () => {
      expect(plan.if).toBe(
        "github.repository == 'openplanr/OpenPlanr' && vars.NPM_PUBLISH_ENABLED == 'true'",
      );
    });

    it('keeps every waiting run while one waits for approval', () => {
      expect(workflow.concurrency).toEqual({
        group: 'npm-release',
        'cancel-in-progress': false,
        queue: 'max',
      });
    });

    it('requires verified content before it installs or builds anything', () => {
      const [checkout, node, rule, install] = verify.steps;
      expect(checkout).toEqual({
        uses: expect.stringMatching(/^actions\/checkout@/u),
        with: { ref: '${{ needs.plan.outputs.commit }}', 'persist-credentials': false },
      });
      expect(node.uses).toMatch(/^actions\/setup-node@/u);
      // Equality also rules out `if` and `continue-on-error`.
      expect(rule).toEqual({
        name: 'Require a commit on main with verified content',
        env: {
          GH_TOKEN: '${{ github.token }}',
          RELEASE_COMMIT: '${{ needs.plan.outputs.commit }}',
        },
        run: 'node scripts/release-train/verified-commit.mjs --repo "$GITHUB_REPOSITORY" --commit "$RELEASE_COMMIT"',
      });
      expect(install).toEqual({ run: 'npm ci' });
      const withToken = verify.steps.filter((step) => /token/iu.test(JSON.stringify(step.env)));
      expect(withToken).toEqual([rule]);
      expect([workflow.env, verify.env]).toEqual([undefined, undefined]);
    });

    it('publishes only after the rule passed and the release environment approved', () => {
      expect(verify.needs).toBe('plan');
      expect(verify.if).toBe("needs.plan.outputs.has_pending == 'true'");
      expect(publish.needs).toEqual(['plan', 'verify']);
      expect(publish.if).toBeUndefined();
      expect(publish.environment).toBe('npm-release');
      for (const job of [plan, verify, publish])
        expect(job).not.toHaveProperty('continue-on-error');
    });

    it('gives each job only the permissions it needs', () => {
      expect(workflow.permissions).toEqual({ contents: 'read' });
      expect(plan.permissions).toBeUndefined();
      expect(marketplace.permissions).toBeUndefined();
      expect(verify.permissions).toEqual({
        contents: 'read',
        'pull-requests': 'read',
        statuses: 'read',
      });
      expect(publish.permissions).toEqual({ contents: 'write', 'id-token': 'write' });
    });
  });

  it('certifies one frozen build through deterministic packs and installed bytes', () => {
    const build = releaseArtifactVerifier.indexOf("run('npm', ['run', 'build']");
    const firstPack = releaseArtifactVerifier.indexOf(
      "const first = packCandidate(join(workspace, 'pack-one'), environment)",
    );
    const secondPack = releaseArtifactVerifier.indexOf(
      "const second = packCandidate(join(workspace, 'pack-two'), environment)",
    );

    expect(build).toBeGreaterThan(-1);
    expect(firstPack).toBeGreaterThan(build);
    expect(secondPack).toBeGreaterThan(firstPack);
    expect(releaseArtifactVerifier).toContain(
      "['pack', '--json', '--ignore-scripts', '--pack-destination', destination]",
    );
    expect(releaseArtifactVerifier).toContain(
      'JSON.stringify(firstInventory) === JSON.stringify(secondInventory)',
    );
    expect(releaseArtifactVerifier).toContain(
      'sha256File(first.tarball) === sha256File(second.tarball)',
    );
    expect(releaseArtifactVerifier).toContain('validateExportTargets');
    expect(releaseArtifactVerifier).toContain('validatePackagedMarkdownLinks');
    expect(releaseArtifactVerifier).toMatch(/payloadBytesEqual\(\s*firstInventory/u);
    expect(releaseArtifactVerifier).toMatch(/payloadBytesEqual\(\s*pipelineInventory/u);
  });

  it('packages one repository-bound pipeline candidate and resolves all exports as an installed consumer', () => {
    expect(releaseArtifactVerifier).toContain('resolvePipelineCandidateSourceRoot');
    expect(releaseArtifactVerifier).toContain('pipelineCandidate.root');
    expect(releaseArtifactVerifier).toContain('verifyPackedSourceParity');
    expect(releaseArtifactVerifier).toContain('runInstalledExportProbes');
    expect(releaseArtifactVerifier).not.toContain('resolveOptionalPipelineTarball');
    expect(releasePackageInput).not.toContain('process.env');
    expect(releaseArtifactVerifier).toContain("require.resolve('openplanr/dashboard')");
    expect(releaseArtifactVerifier).toContain("require.resolve('openplanr/dashboard-verifier')");
    expect(releaseArtifactVerifier).toContain(
      "openPlanrRequire.resolve('planr-pipeline/package.json')",
    );
    expect(releaseArtifactVerifier).toContain('verifier.verifyDashboardAssets()');
    expect(releaseArtifactVerifier).toContain('delete environment[key]');
    expect(releaseArtifactVerifier).toContain("'OPENPLANR_PIPELINE_ROOT'");
    expect(releaseArtifactVerifier).toContain("'PLANR_PIPELINE_VERIFIER_SOURCE_ROOT'");
  });

  it('packs the repository-owned pipeline workspace without external checkout authority', () => {
    expect(releaseProofWorkflow).not.toContain('repository: openplanr/planr-pipeline');
    expect(releaseProofWorkflow).not.toContain('OPENPLANR_PIPELINE_ROOT');
    expect(packedWorkspaceVerifier).toContain(
      "const pipelineSourceRoot = path.join(repositoryRoot, 'packages', 'pipeline')",
    );
    expect(packedWorkspaceVerifier).not.toContain(
      "path.join(repositoryRoot, '..', 'planr-pipeline')",
    );
    expect(packedWorkspaceVerifier).toContain("'OPENPLANR_PIPELINE_TARBALL'");
    expect(packedWorkspaceVerifier).toContain('delete environment[key]');
    expect(packedWorkspaceVerifier).not.toContain('process.env.OPENPLANR_PIPELINE_TARBALL');
  });

  it('ships the dashboard verifier as an installed-byte export', () => {
    expect(packageManifest.exports['./dashboard-verifier']).toEqual({
      import: './lib/dashboard-verifier.mjs',
      types: './lib/dashboard-verifier.d.mts',
      default: './lib/dashboard-verifier.mjs',
    });
    expect(packageManifest.files).toContain('lib/');
  });

  it('ships every local guide referenced by the package entry points', () => {
    expect(packageManifest.files).toEqual(
      expect.arrayContaining([
        'CONTRIBUTING.md',
        'docs/ARTIFACT_REVIEW.md',
        'docs/CLI.md',
        'docs/CROSS_RUNTIME_SETUP.md',
        'docs/TROUBLESHOOTING.md',
      ]),
    );
  });

  it('keeps packaged guides on the current deterministic command surface', () => {
    const retiredExamples = [
      'planr plan',
      'planr refine',
      'planr revise',
      'planr estimate',
      'planr pipeline',
      'planr spec decompose',
      'openplanr backlog prioritize',
      'openplanr backlog promote',
      'openplanr backlog close',
      'openplanr sprint add',
      'openplanr sprint status',
      'openplanr sprint history',
      'openplanr quick promote',
      'openplanr story create --epic',
      'openplanr init --no-ai',
      'openplanr init --no-pipeline-rules',
    ];
    for (const guide of packagedGuides) {
      for (const example of retiredExamples) expect(guide).not.toContain(example);
    }
  });

  it('registers the complete public Operate facade used by packed release verification', () => {
    expect(operationsRegistration).toContain("from '../operate.js'");
    expect(operationsRegistration).not.toContain('operate-utilities');
    for (const verifier of [releaseArtifactVerifier, releaseJourneyVerifier]) {
      expect(verifier).toContain("['operate', 'recovery', 'inspect', '--json']");
    }
  });

  it('builds a bundled Operate verifier without Git, network, or sibling checkout discovery', () => {
    expect(bundledOperateVerifier).toContain("implementation: 'bundled-compatibility-reader'");
    expect(bundledOperateVerifier).toContain('const STORE_VERSION = 3');
    expect(bundledOperateVerifier).toContain('verifyJournal');
    expect(bundledOperateVerifier).toContain('replayIndexProjection');
    expect(bundledOperateVerifier).not.toMatch(
      /(?:from ['"]\.\/store\.js['"]|from ['"]\.\/composition\.js['"]|planr-pipeline\/protocol)/u,
    );
    expect(bundledOperateVerifier).not.toMatch(
      /(?:child_process|execFile|spawn|git|npm|VERIFIER_SOURCE_ROOT)/u,
    );
    expect(packageManifest.files).not.toContain(
      'scripts/create-pinned-legacy-operate-replay-proof.mjs',
    );
  });

  it('probes the packed Node CLI through the current read-only Operate contract', () => {
    for (const verifier of [releaseArtifactVerifier, releaseJourneyVerifier]) {
      expect(verifier).toContain("['operate', 'recovery', 'inspect', '--json']");
      expect(verifier).toContain("inspection.operation === 'operate.recovery.inspect'");
      expect(verifier).toContain("inspection.data?.status === 'empty'");
      expect(verifier).toContain(
        "inspection.data?.integrityBoundary?.model === 'project-local-integrity'",
      );
      expect(verifier).not.toContain("['operate', 'inspect', '--json']");
      expect(verifier).not.toContain("protocolVersion === '1.4.0'");
    }
  });

  it('accepts exactly one fixed repository-bound pipeline candidate', () => {
    const directory = mkdtempSync(join(tmpdir(), 'openplanr-release-input-'));
    try {
      const openPlanrRoot = join(directory, 'packages', 'cli');
      const sibling = join(directory, 'packages', 'pipeline');
      mkdirSync(openPlanrRoot, { recursive: true });
      mkdirSync(sibling, { recursive: true });
      writeFileSync(
        join(sibling, 'package.json'),
        '{"name":"planr-pipeline","version":"0.44.0"}\n',
      );
      const candidate = resolvePipelineCandidateSourceRoot({ openPlanrRoot });
      expect(candidate.kind).toBe('workspace-package');
      expect(candidate.root).toBe(realpathSync(sibling));
      expect(isPathInside(directory, sibling)).toBe(true);
      expect(isPathInside(directory, directory)).toBe(false);

      const ciCandidate = join(directory, 'ci-candidate');
      mkdirSync(ciCandidate, { recursive: true });
      writeFileSync(
        join(ciCandidate, 'package.json'),
        '{"name":"planr-pipeline","version":"0.44.0"}\n',
      );
      expect(() =>
        resolvePipelineCandidateSourceRoot({
          openPlanrRoot,
          candidateLocations: [
            { kind: 'workspace-package', path: realpathSync(sibling) },
            { kind: 'test-second-candidate', path: realpathSync(ciCandidate) },
          ],
        }),
      ).toThrow(
        'More than one bounded planr-pipeline candidate exists; candidate custody is ambiguous.',
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
