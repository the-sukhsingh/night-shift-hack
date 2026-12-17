import type { WorkflowTemplateId } from './types.js';

export interface WorkflowTemplateDef {
  id: WorkflowTemplateId;
  name: string;
  description: string;
  defaultRole: 'scanner' | 'tirion' | 'verifier' | 'reporter';
  keywords: string[];
}

export const PRECREATED_WORKFLOWS: WorkflowTemplateDef[] = [
  {
    id: 'sonarqube-remediate',
    name: 'Tech-Debt & SonarQube Auto-Remediation',
    description: 'Scans repo via SonarQube Cloud, prioritizes blocker/major issues, invokes Tirion to fix, and re-verifies Quality Gate.',
    defaultRole: 'tirion',
    keywords: ['sonar', 'sonarqube', 'tech debt', 'debt', 'lint', 'refactor', 'blocker', 'bug', 'quality'],
  },
  {
    id: 'test-gen',
    name: 'Automated Test Generation & Coverage Boost',
    description: 'Identifies low-coverage modules, generates unit/integration tests via Tirion, and verifies coverage delta.',
    defaultRole: 'tirion',
    keywords: ['test', 'tests', 'unit', 'coverage', 'vitest', 'jest', 'spec'],
  },
  {
    id: 'cve-patch',
    name: 'Dependency & Security CVE Patching',
    description: 'Audits dependencies for CVEs, applies safe upgrades, runs regression tests + SonarQube security scan.',
    defaultRole: 'tirion',
    keywords: ['cve', 'dependency', 'dependencies', 'security', 'vulnerability', 'audit', 'upgrade', 'package'],
  },
  {
    id: 'repo-audit',
    name: 'Nightly Repo Health Audit & Documentation Sync',
    description: 'Checks stale docs, broken links, dead code, and README/API drift, updating docs on a clean branch.',
    defaultRole: 'tirion',
    keywords: ['doc', 'docs', 'readme', 'documentation', 'health', 'audit', 'dead code', 'stale'],
  },
];
