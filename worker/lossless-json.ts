function isJsonWhitespace(value: string) {
  return /[ \n\r\t]/.test(value);
}

class LosslessJsonParser {
  private index = 0;
  private valueCount = 0;

  constructor(private readonly text: string, private readonly limits: { depth: number; values: number }) {}

  parse(): unknown {
    this.skipWhitespace();
    const value = this.parseValue(0);
    this.skipWhitespace();
    if (this.index !== this.text.length) this.fail();
    return value;
  }

  private fail(): never {
    throw new SyntaxError('Malformed JSON');
  }

  private skipWhitespace() {
    while (this.index < this.text.length && isJsonWhitespace(this.text[this.index])) this.index += 1;
  }

  private parseValue(depth: number): unknown {
    this.valueCount += 1;
    if (depth > this.limits.depth || this.valueCount > this.limits.values) this.fail();
    this.skipWhitespace();
    const current = this.text[this.index];
    if (current === '{') return this.parseObject(depth + 1);
    if (current === '[') return this.parseArray(depth + 1);
    if (current === '"') return this.parseString();
    return this.parseScalar(current);
  }

  private parseScalar(current: string) {
    if (current === 't') return this.parseLiteral('true', true);
    if (current === 'f') return this.parseLiteral('false', false);
    if (current === 'n') return this.parseLiteral('null', null);
    return this.parseNumberToken();
  }

  private parseObject(depth: number): Record<string, unknown> {
    this.index += 1;
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    this.skipWhitespace();
    if (this.text[this.index] === '}') {
      this.index += 1;
      return result;
    }
    while (this.index < this.text.length) {
      this.skipWhitespace();
      if (this.text[this.index] !== '"') return this.fail();
      const key = this.parseString();
      if (Object.prototype.hasOwnProperty.call(result, key)) return this.fail();
      this.skipWhitespace();
      if (this.text[this.index] !== ':') return this.fail();
      this.index += 1;
      result[key] = this.parseValue(depth);
      this.skipWhitespace();
      if (this.text[this.index] === '}') {
        this.index += 1;
        return result;
      }
      if (this.text[this.index] !== ',') return this.fail();
      this.index += 1;
    }
    return this.fail();
  }

  private parseArray(depth: number): unknown[] {
    this.index += 1;
    const result: unknown[] = [];
    this.skipWhitespace();
    if (this.text[this.index] === ']') {
      this.index += 1;
      return result;
    }
    while (this.index < this.text.length) {
      result.push(this.parseValue(depth));
      this.skipWhitespace();
      if (this.text[this.index] === ']') {
        this.index += 1;
        return result;
      }
      if (this.text[this.index] !== ',') return this.fail();
      this.index += 1;
    }
    return this.fail();
  }

  private parseLiteral(literal: string, value: boolean | null) {
    if (this.text.slice(this.index, this.index + literal.length) !== literal) return this.fail();
    this.index += literal.length;
    return value;
  }

  private parseString(): string {
    const start = this.index++;
    while (this.index < this.text.length) {
      const character = this.text[this.index++];
      if (character === '\\') this.index++;
      if (character === '"') {
        try {
          return JSON.parse(this.text.slice(start, this.index)) as string;
        } catch {
          return this.fail();
        }
      }
    }
    return this.fail();
  }

  private parseNumberToken(): string {
    const number = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    number.lastIndex = this.index;
    const token = number.exec(this.text);
    if (!token) return this.fail();
    this.index = number.lastIndex;
    return token[0];
  }
}

export function parseLosslessJson(text: string, limits: { depth: number; values: number }): unknown {
  return new LosslessJsonParser(text, limits).parse();
}
