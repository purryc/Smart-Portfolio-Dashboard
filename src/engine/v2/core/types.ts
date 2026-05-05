export * from './slice.ts';

export interface FactorContribution {
  factor_name: string;
  ticker: string;
  value: number;
  beta: number;
  signal_prob: number;
  contribution: number;
  rationale: string;
  as_of?: string;
  metadata?: Record<string, unknown>;
}
