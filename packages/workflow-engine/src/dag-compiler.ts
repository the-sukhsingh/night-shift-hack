import { PRECREATED_WORKFLOWS } from './templates.js';
import type { TaskItem, WorkflowDAG, WorkflowNode } from './types.js';

/**
 * Compiles a natural-language prompt (and optional clarifier answers) into a
 * Wildcard Workflow DAG composed from the 4 pre-created workflow templates.
 */
export function compilePromptToDAG(
  prompt: string,
  answers: Record<string, string> = {},
): WorkflowDAG {
  const normalized = `${prompt} ${Object.values(answers).join(' ')}`.toLowerCase();
  const matched = PRECREATED_WORKFLOWS.filter((tpl) =>
    tpl.keywords.some((kw) => normalized.includes(kw)),
  );

  // Default to SonarQube remediation if no specific template keyword matched
  const selected = matched.length > 0 ? matched : [PRECREATED_WORKFLOWS[0]!];

  const nodes: WorkflowNode[] = [];
  let prevId: string | null = null;

  selected.forEach((tpl, idx) => {
    const id = `n${idx + 1}`;
    nodes.push({
      id,
      template: tpl.id,
      label: tpl.name,
      dependsOn: prevId ? [prevId] : [],
      params: answers,
    });
    prevId = id;
  });

  nodes.push({
    id: `n${nodes.length + 1}`,
    template: 'morning-report',
    label: 'Compile Morning Report & Dispatch Notifications',
    dependsOn: prevId ? [prevId] : [],
    params: answers,
  });

  return { nodes };
}

/** Returns workflow nodes in topological execution order; throws on cycles. */
export function topologicalSort(dag: WorkflowDAG): WorkflowNode[] {
  const nodeMap = new Map(dag.nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const node of dag.nodes) {
    inDegree.set(node.id, node.dependsOn.length);
    for (const dep of node.dependsOn) {
      if (!nodeMap.has(dep)) {
        throw new Error(`Workflow DAG references unknown dependency "${dep}"`);
      }
      const list = adj.get(dep) ?? [];
      list.push(node.id);
      adj.set(dep, list);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  const ordered: WorkflowNode[] = [];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    ordered.push(nodeMap.get(currentId)!);
    for (const nextId of adj.get(currentId) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) queue.push(nextId);
    }
  }

  if (ordered.length !== dag.nodes.length) {
    throw new Error('Workflow DAG contains a cycle');
  }
  return ordered;
}

/** Expands a compiled WorkflowDAG into atomic `tasks.md` items. */
export function dagToInitialTasks(dag: WorkflowDAG, maxRetries = 3): TaskItem[] {
  const ordered = topologicalSort(dag);
  const nodeToLastTask = new Map<string, string>();
  const tasks: TaskItem[] = [];
  let counter = 1;

  for (const node of ordered) {
    const upstreamTaskIds = node.dependsOn
      .map((d) => nodeToLastTask.get(d))
      .filter((id): id is string => Boolean(id));

    if (node.template === 'morning-report') {
      const id = `T-${String(counter++).padStart(2, '0')}`;
      tasks.push({
        id,
        status: '[ ]',
        role: 'reporter',
        title: node.label,
        deps: upstreamTaskIds,
        retries: 0,
        maxRetries: 1,
      });
      nodeToLastTask.set(node.id, id);
      continue;
    }

    const scanId = `T-${String(counter++).padStart(2, '0')}`;
    tasks.push({
      id: scanId,
      status: '[ ]',
      role: 'scanner',
      title: `Baseline scan for ${node.label}`,
      deps: upstreamTaskIds,
      retries: 0,
      maxRetries,
    });

    const workId = `T-${String(counter++).padStart(2, '0')}`;
    tasks.push({
      id: workId,
      status: '[ ]',
      role: 'tirion',
      title: `Execute ${node.label} via Tirion`,
      deps: [scanId],
      retries: 0,
      maxRetries,
    });

    const verifyId = `T-${String(counter++).padStart(2, '0')}`;
    tasks.push({
      id: verifyId,
      status: '[ ]',
      role: 'verifier',
      title: `Verify tests & SonarQube Quality Gate (${node.label})`,
      deps: [workId],
      retries: 0,
      maxRetries,
    });

    nodeToLastTask.set(node.id, verifyId);
  }

  return tasks;
}
