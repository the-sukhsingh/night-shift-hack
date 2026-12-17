import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  StateStore,
  compilePromptToDAG,
  dagToInitialTasks,
  evaluateClarification,
  parseTasksMarkdown,
  scrubSecrets,
  serializeTasksMarkdown,
  topologicalSort,
} from '../index.js';

const tempDirs: string[] = [];

async function makeTempWorkspace(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nightshift-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('ClarifierGate', () => {
  it('never blocks scheduled cron_run executions', () => {
    const res = evaluateClarification('do stuff', 'cron_run');
    expect(res.needsClarification).toBe(false);
    expect(res.questions).toHaveLength(0);
  });

  it('asks schedule + scope + channel on underspecified cron_create', () => {
    const res = evaluateClarification('clean up repo', 'cron_create');
    expect(res.needsClarification).toBe(true);
    expect(res.questions.map((q) => q.id)).toEqual([
      'workflow_scope',
      'report_channels',
      'cron_schedule',
    ]);
  });

  it('skips clarification on adhoc prompt with clear workflow and channel', () => {
    const res = evaluateClarification('Fix SonarQube issues and post to Slack', 'adhoc');
    expect(res.needsClarification).toBe(false);
  });
});

describe('Wildcard DAG Compiler', () => {
  it('compiles multi-workflow prompt into topologically valid DAG and tasks', () => {
    const dag = compilePromptToDAG('Fix SonarQube blockers, add unit tests, and send Slack report');
    const ordered = topologicalSort(dag);
    expect(ordered.map((n) => n.template)).toEqual([
      'sonarqube-remediate',
      'test-gen',
      'morning-report',
    ]);

    const tasks = dagToInitialTasks(dag, 3);
    expect(tasks.length).toBe(7); // 3 tasks per coding node * 2 + 1 reporter
    expect(tasks[tasks.length - 1]?.role).toBe('reporter');
  });
});

describe('StateStore & Filesystem-as-State', () => {
  it('round-trips tasks.md and advances runnable tasks atomically', async () => {
    const ws = await makeTempWorkspace();
    const store = new StateStore(ws);
    const dag = compilePromptToDAG('Add unit tests');
    const tasks = dagToInitialTasks(dag, 3);

    await store.initRun(
      {
        runId: 'run_01',
        prompt: 'Add unit tests',
        triggerType: 'adhoc',
        branch: 'nightshift/run_01',
        status: 'running',
        prMode: 'ready',
        maxRetries: 3,
        channels: ['github'],
        startedAt: '2026-12-17T00:00:00Z',
        dag,
      },
      tasks,
    );

    const first = await store.nextRunnableTask('run_01');
    expect(first?.id).toBe('T-01');

    await store.updateTaskStatus('run_01', 'T-01', '[x]');
    const second = await store.nextRunnableTask('run_01');
    expect(second?.id).toBe('T-02');

    await store.appendGlobalMemory('Fixed token test with ghp_123456789012345678901234567890');
    const mem = await store.readGlobalMemory();
    expect(mem).toContain('[REDACTED_SECRET]');
    expect(mem).not.toContain('ghp_');
  });

  it('parses and serializes tasks.md deterministically', () => {
    const md = serializeTasksMarkdown('run_x', [
      { id: 'T-01', status: '[x]', role: 'scanner', title: 'Scan repo', deps: [], retries: 0, maxRetries: 3 },
      { id: 'T-02', status: '[/]', role: 'tirion', title: 'Fix bug', deps: ['T-01'], retries: 1, maxRetries: 3 },
    ]);
    const parsed = parseTasksMarkdown(md);
    expect(parsed).toHaveLength(2);
    expect(parsed[1]?.deps).toEqual(['T-01']);
    expect(parsed[1]?.retries).toBe(1);
    expect(scrubSecrets('https://hooks.slack.com/services/T00/B00/XXXX')).toBe('[REDACTED_SECRET]');
  });
});
