import type { ValidationError } from 'class-validator';

export interface ValidationIssue {
  field: string;
  messages: string[];
}

function collect(errors: ValidationError[], parentPath: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    if (error.constraints) {
      issues.push({ field, messages: Object.values(error.constraints) });
    }
    if (error.children && error.children.length > 0) {
      issues.push(...collect(error.children, field));
    }
  }
  return issues;
}

export function flattenValidationErrors(errors: ValidationError[]): ValidationIssue[] {
  return collect(errors, '');
}
