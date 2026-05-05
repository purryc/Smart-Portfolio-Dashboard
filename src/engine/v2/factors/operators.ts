export type Series = number[];
export type CrossSection = Map<string, number>;
export type GroupMap = Map<string, string | number>;

const finite = (value: number) => Number.isFinite(value);

const tail = (values: Series, n: number) => values.slice(Math.max(0, values.length - n));

export function Mean(values: Series, n = values.length): number {
  const sample = tail(values, n).filter(finite);
  return sample.length ? sample.reduce((sum, value) => sum + value, 0) / sample.length : NaN;
}

export function Std(values: Series, n = values.length): number {
  const sample = tail(values, n).filter(finite);
  if (sample.length < 2) return NaN;
  const mean = Mean(sample);
  const variance = sample.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sample.length;
  return Math.sqrt(variance);
}

export function Ref(values: Series, n: number): number {
  const index = values.length - 1 - n;
  return index >= 0 ? values[index] : NaN;
}

export function Delta(values: Series, n: number): number {
  const current = values.at(-1);
  const previous = Ref(values, n);
  return current === undefined || !finite(previous) ? NaN : current - previous;
}

export function Ret(values: Series, n: number): number {
  const current = values.at(-1);
  const previous = Ref(values, n);
  return current === undefined || !finite(previous) || previous === 0 ? NaN : current / previous - 1;
}

export function EMA(values: Series, n: number): number {
  const sample = values.filter(finite);
  if (!sample.length) return NaN;
  const alpha = 2 / (n + 1);
  return sample.reduce((ema, value, index) => (index === 0 ? value : alpha * value + (1 - alpha) * ema), sample[0]);
}

export function Corr(left: Series, right: Series, n = Math.min(left.length, right.length)): number {
  const x = tail(left, n);
  const y = tail(right, n);
  const pairs = x.map((value, index) => [value, y[index]] as const).filter(([a, b]) => finite(a) && finite(b));
  if (pairs.length < 2) return NaN;
  const xMean = Mean(pairs.map(([value]) => value));
  const yMean = Mean(pairs.map(([, value]) => value));
  const cov = pairs.reduce((sum, [a, b]) => sum + (a - xMean) * (b - yMean), 0) / pairs.length;
  const xStd = Std(pairs.map(([value]) => value));
  const yStd = Std(pairs.map(([, value]) => value));
  return xStd === 0 || yStd === 0 ? NaN : cov / (xStd * yStd);
}

export function Slope(left: Series, rightOrN: Series | number, maybeN?: number): number {
  const y = typeof rightOrN === 'number' ? tail(left, rightOrN) : tail(left, maybeN ?? Math.min(left.length, rightOrN.length));
  const x = typeof rightOrN === 'number'
    ? y.map((_, index) => index + 1)
    : tail(rightOrN, maybeN ?? Math.min(left.length, rightOrN.length));
  const pairs = y.map((value, index) => [x[index], value] as const).filter(([a, b]) => finite(a) && finite(b));
  if (pairs.length < 2) return NaN;
  const xMean = Mean(pairs.map(([value]) => value));
  const yMean = Mean(pairs.map(([, value]) => value));
  const denominator = pairs.reduce((sum, [value]) => sum + (value - xMean) ** 2, 0);
  return denominator === 0 ? NaN : pairs.reduce((sum, [a, b]) => sum + (a - xMean) * (b - yMean), 0) / denominator;
}

export function Rank(values: CrossSection): CrossSection {
  const sorted = [...values.entries()]
    .filter(([, value]) => finite(value))
    .sort((a, b) => a[1] - b[1]);
  const result = new Map<string, number>();
  if (!sorted.length) return result;
  sorted.forEach(([ticker], index) => {
    result.set(ticker, sorted.length === 1 ? 1 : (index + 1) / sorted.length);
  });
  return result;
}

export function CSRankNorm(values: CrossSection): CrossSection {
  return new Map([...Rank(values)].map(([ticker, rank]) => [ticker, (rank - 0.5) * 3.46]));
}

export function ZScore(values: CrossSection): CrossSection {
  const sample = [...values.values()].filter(finite);
  const mean = Mean(sample);
  const std = Std(sample);
  return new Map([...values].map(([ticker, value]) => [ticker, std === 0 || !finite(std) ? 0 : (value - mean) / std]));
}

export function Neutralize(values: CrossSection, groups: GroupMap): CrossSection {
  const buckets = new Map<string | number, number[]>();
  values.forEach((value, ticker) => {
    const group = groups.get(ticker);
    if (group === undefined || !finite(value)) return;
    buckets.set(group, [...(buckets.get(group) ?? []), value]);
  });
  const means = new Map([...buckets].map(([group, groupValues]) => [group, Mean(groupValues)]));
  return new Map([...values].map(([ticker, value]) => {
    const group = groups.get(ticker);
    const mean = group === undefined ? 0 : means.get(group) ?? 0;
    return [ticker, value - mean];
  }));
}
