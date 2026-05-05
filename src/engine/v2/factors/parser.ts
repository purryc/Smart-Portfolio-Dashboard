import {
  Corr,
  Delta,
  EMA,
  Mean,
  Ref,
  Ret,
  Slope,
  Std,
} from './operators.ts';

export type AstNode = NumberNode | FieldNode | UnaryNode | BinaryNode | CallNode;

export interface NumberNode {
  type: 'number';
  value: number;
}

export interface FieldNode {
  type: 'field';
  name: string;
}

export interface UnaryNode {
  type: 'unary';
  operator: '-';
  argument: AstNode;
}

export interface BinaryNode {
  type: 'binary';
  operator: '+' | '-' | '*' | '/';
  left: AstNode;
  right: AstNode;
}

export interface CallNode {
  type: 'call';
  name: string;
  args: AstNode[];
}

export interface EvalContext {
  ticker: string;
  as_of: string;
  fields: Map<string, number | number[] | string | undefined>;
  crossSection?: Map<string, Map<string, number | string>>;
}

export interface CompiledFactor {
  ast: AstNode;
  dependencies: string[];
  evaluate(ctx: EvalContext): EvalValue;
}

export type EvalValue = number | number[] | string;

type Token =
  | { type: 'number'; value: string }
  | { type: 'field'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma'; value: ',' }
  | { type: 'eof'; value: '' };

const scalar = (value: number | number[] | string): number => {
  if (typeof value === 'number') return value;
  if (Array.isArray(value)) return value.at(-1) ?? NaN;
  return Number(value);
};

const series = (value: number | number[] | string): number[] => {
  if (Array.isArray(value)) return value;
  const asNumber = scalar(value);
  return Number.isFinite(asNumber) ? [asNumber] : [];
};

const binary = (operator: BinaryNode['operator'], left: number, right: number) => {
  if (operator === '+') return left + right;
  if (operator === '-') return left - right;
  if (operator === '*') return left * right;
  return right === 0 ? NaN : left / right;
};

function tokenize(expression: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < expression.length) {
    const char = expression[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '$') {
      const match = expression.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*/);
      if (!match) throw new Error(`Invalid field at ${index}`);
      tokens.push({ type: 'field', value: match[0] });
      index += match[0].length;
      continue;
    }
    if (/[0-9.]/.test(char)) {
      const match = expression.slice(index).match(/^(?:\d+\.?\d*|\.\d+)/);
      if (!match) throw new Error(`Invalid number at ${index}`);
      tokens.push({ type: 'number', value: match[0] });
      index += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      const match = expression.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (!match) throw new Error(`Invalid identifier at ${index}`);
      tokens.push({ type: 'ident', value: match[0] });
      index += match[0].length;
      continue;
    }
    if (char === '+' || char === '-' || char === '*' || char === '/') {
      tokens.push({ type: 'op', value: char });
      index += 1;
      continue;
    }
    if (char === '(' || char === ')') {
      tokens.push({ type: 'paren', value: char });
      index += 1;
      continue;
    }
    if (char === ',') {
      tokens.push({ type: 'comma', value: char });
      index += 1;
      continue;
    }
    throw new Error(`Unexpected character "${char}" at ${index}`);
  }
  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

export class ExpressionParser {
  private tokens: Token[] = [];
  private index = 0;

  parse(expression: string): AstNode {
    this.tokens = tokenize(expression);
    this.index = 0;
    const ast = this.parseExpression();
    this.expect('eof');
    return ast;
  }

  compile(expression: string): CompiledFactor {
    const ast = this.parse(expression);
    return {
      ast,
      dependencies: [...this.dependencies(ast)],
      evaluate: (ctx) => this.evaluate(ast, ctx),
    };
  }

  evaluate(ast: AstNode, ctx: EvalContext): EvalValue {
    if (ast.type === 'number') return ast.value;
    if (ast.type === 'field') return ctx.fields.get(ast.name) ?? NaN;
    if (ast.type === 'unary') return -scalar(this.evaluate(ast.argument, ctx));
    if (ast.type === 'binary') {
      return binary(ast.operator, scalar(this.evaluate(ast.left, ctx)), scalar(this.evaluate(ast.right, ctx)));
    }
    return this.evaluateCall(ast, ctx);
  }

  dependencies(ast: AstNode, found = new Set<string>()): Set<string> {
    if (ast.type === 'field') found.add(ast.name);
    if (ast.type === 'unary') this.dependencies(ast.argument, found);
    if (ast.type === 'binary') {
      this.dependencies(ast.left, found);
      this.dependencies(ast.right, found);
    }
    if (ast.type === 'call') ast.args.forEach((arg) => this.dependencies(arg, found));
    return found;
  }

  private evaluateCall(ast: CallNode, ctx: EvalContext): number {
    const name = ast.name.toLowerCase();
    const args = ast.args.map((arg) => this.evaluate(arg, ctx));
    if (name === 'mean') return Mean(series(args[0]), scalar(args[1]));
    if (name === 'std') return Std(series(args[0]), scalar(args[1]));
    if (name === 'ref') return Ref(series(args[0]), scalar(args[1]));
    if (name === 'delta') return Delta(series(args[0]), scalar(args[1]));
    if (name === 'ret') return Ret(series(args[0]), scalar(args[1]));
    if (name === 'ema') return EMA(series(args[0]), scalar(args[1]));
    if (name === 'corr') return Corr(series(args[0]), series(args[1]), scalar(args[2]));
    if (name === 'slope') {
      return ast.args.length === 2
        ? Slope(series(args[0]), scalar(args[1]))
        : Slope(series(args[0]), series(args[1]), scalar(args[2]));
    }
    if (name === 'rank' || name === 'csranknorm' || name === 'zscore' || name === 'neutralize') {
      return scalar(args[0]);
    }
    throw new Error(`Unsupported factor operator: ${ast.name}`);
  }

  private parseExpression(): AstNode {
    return this.parseBinary(0);
  }

  private parseBinary(minPrecedence: number): AstNode {
    let left = this.parseUnary();
    while (this.current().type === 'op' && this.precedence(this.current().value) >= minPrecedence) {
      const operator = this.advance().value as BinaryNode['operator'];
      const right = this.parseBinary(this.precedence(operator) + 1);
      left = { type: 'binary', operator, left, right };
    }
    return left;
  }

  private parseUnary(): AstNode {
    if (this.current().type === 'op' && this.current().value === '-') {
      this.advance();
      return { type: 'unary', operator: '-', argument: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): AstNode {
    const token = this.advance();
    if (token.type === 'number') return { type: 'number', value: Number(token.value) };
    if (token.type === 'field') return { type: 'field', name: token.value };
    if (token.type === 'paren' && token.value === '(') {
      const expression = this.parseExpression();
      this.expect('paren', ')');
      return expression;
    }
    if (token.type === 'ident') {
      this.expect('paren', '(');
      const args: AstNode[] = [];
      if (!(this.current().type === 'paren' && this.current().value === ')')) {
        do {
          args.push(this.parseExpression());
          if (this.current().type !== 'comma') break;
          this.advance();
        } while (true);
      }
      this.expect('paren', ')');
      return { type: 'call', name: token.value, args };
    }
    throw new Error(`Unexpected token ${token.type}`);
  }

  private precedence(operator: string): number {
    return operator === '*' || operator === '/' ? 2 : 1;
  }

  private current(): Token {
    return this.tokens[this.index];
  }

  private advance(): Token {
    return this.tokens[this.index++];
  }

  private expect(type: Token['type'], value?: Token['value']) {
    const token = this.advance();
    if (token.type !== type || (value !== undefined && token.value !== value)) {
      throw new Error(`Expected ${value ?? type}, got ${token.value || token.type}`);
    }
  }
}
