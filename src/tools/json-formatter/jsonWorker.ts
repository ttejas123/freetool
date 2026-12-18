interface JsonRow {
  path: string;
  parentPaths: string[];
  key: string | null;
  value: unknown;
  type: string;
  indent: number;
  isExpandable: boolean;
  isArrayItem: boolean;
}

interface ProcessRequest {
  action: 'process';
  requestId: number;
  input: string;
  indent: number | string;
  minified: boolean;
}

const repairJson = (input: string): string => {
  let repaired = input.trim();
  repaired = repaired.replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$]*)(\s*:)/g, '$1"$2"$3');
  repaired = repaired.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"');
  repaired = repaired.replace(/,\s*([}\]])/g, '$1');
  repaired = repaired.replace(/:\s*undefined/g, ': null');
  repaired = repaired.replace(/:\s*NaN/g, ': null');
  return repaired;
};

const flattenJson = (
  data: unknown,
  path = '$',
  indent = 0,
  rows: JsonRow[] = [],
  parentPaths: string[] = [],
): JsonRow[] => {
  const type = data === null ? 'null' : typeof data;
  const isArray = Array.isArray(data);

  if (isArray) {
    rows.push({ path, parentPaths, key: null, value: '[', type: 'array_start', indent, isExpandable: true, isArrayItem: false });
    data.forEach((item, index) => {
      flattenJson(item, `${path}[${index}]`, indent + 1, rows, [...parentPaths, path]);
    });
    rows.push({ path, parentPaths, key: null, value: ']', type: 'array_end', indent, isExpandable: false, isArrayItem: false });
  } else if (data !== null && typeof data === 'object') {
    rows.push({ path, parentPaths, key: null, value: '{', type: 'object_start', indent, isExpandable: true, isArrayItem: false });
    Object.entries(data).forEach(([key, value]) => {
      const childPath = `${path}[${JSON.stringify(key)}]`;
      const isComplex = typeof value === 'object' && value !== null;

      if (!isComplex) {
        rows.push({
          path: childPath,
          parentPaths: [...parentPaths, path],
          key,
          value,
          type: value === null ? 'null' : typeof value,
          indent: indent + 1,
          isExpandable: false,
          isArrayItem: false,
        });
      } else {
        rows.push({
          path: childPath,
          parentPaths: [...parentPaths, path],
          key,
          value: null,
          type: 'key_only',
          indent: indent + 1,
          isExpandable: false,
          isArrayItem: false,
        });
        flattenJson(value, childPath, indent + 1, rows, [...parentPaths, path]);
      }
    });
    rows.push({ path, parentPaths, key: null, value: '}', type: 'object_end', indent, isExpandable: false, isArrayItem: false });
  } else {
    rows.push({ path, parentPaths, key: null, value: data, type, indent, isExpandable: false, isArrayItem: false });
  }

  return rows;
};

const getErrorLocation = (message: string, input: string) => {
  const nativePosition = message.match(/position\s+(\d+)/i);
  const offset = nativePosition
    ? Number(nativePosition[1])
    : findJsonErrorOffset(input);
  const precedingText = input.slice(0, offset);
  const lines = precedingText.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
};

const findJsonErrorOffset = (input: string): number => {
  let index = 0;
  const invalidJson = Symbol('invalid-json');
  const failAt = (position = index): never => {
    index = position;
    throw invalidJson;
  };
  const skipWhitespace = () => {
    while (/[ \t\r\n]/.test(input[index] ?? '') && index < input.length) index += 1;
  };

  const parseString = () => {
    index += 1;
    while (index < input.length) {
      const character = input[index];
      index += 1;
      if (character === '"') return;
      if (character.charCodeAt(0) < 0x20) failAt(index - 1);
      if (character !== '\\') continue;

      if (index >= input.length) failAt(input.length);
      const escape = input[index];
      index += 1;
      if (escape === 'u') {
        for (let digit = 0; digit < 4; digit += 1) {
          if (!/[0-9a-f]/i.test(input[index] ?? '')) failAt(index);
          index += 1;
        }
      } else if (!'"\\/bfnrt'.includes(escape)) {
        failAt(index - 1);
      }
    }
    failAt(input.length);
  };

  const parseValue = (): void => {
    skipWhitespace();
    const character = input[index];

    if (character === '{') {
      index += 1;
      skipWhitespace();
      if (input[index] === '}') {
        index += 1;
        return;
      }
      while (index < input.length) {
        if (input[index] !== '"') failAt();
        parseString();
        skipWhitespace();
        if (input[index] !== ':') failAt();
        index += 1;
        parseValue();
        skipWhitespace();
        if (input[index] === '}') {
          index += 1;
          return;
        }
        if (input[index] !== ',') failAt();
        index += 1;
        skipWhitespace();
      }
      failAt(input.length);
    }

    if (character === '[') {
      index += 1;
      skipWhitespace();
      if (input[index] === ']') {
        index += 1;
        return;
      }
      while (index < input.length) {
        parseValue();
        skipWhitespace();
        if (input[index] === ']') {
          index += 1;
          return;
        }
        if (input[index] !== ',') failAt();
        index += 1;
        skipWhitespace();
      }
      failAt(input.length);
    }

    if (character === '"') {
      parseString();
      return;
    }

    if (character === 't' || character === 'f' || character === 'n') {
      const literal = character === 't' ? 'true' : character === 'f' ? 'false' : 'null';
      for (const expected of literal) {
        if (input[index] !== expected) failAt();
        index += 1;
      }
      return;
    }

    if (character === '-' || /[0-9]/.test(character ?? '')) {
      const number = input.slice(index).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
      if (!number) return failAt();
      index += number[0].length;
      return;
    }

    failAt();
  };

  try {
    parseValue();
    skipWhitespace();
  } catch {
    return index;
  }
  return index;
};

self.onmessage = ({ data }: MessageEvent<ProcessRequest>) => {
  const { requestId, input, indent, minified } = data;
  if (!input.trim()) {
    self.postMessage({
      action: 'result',
      requestId,
      input,
      indent,
      minified,
      isValid: false,
      flatRows: [],
      formattedString: '',
      needsFix: false,
      repairPreview: null,
    });
    return;
  }

  try {
    const parsedJson: unknown = JSON.parse(input);
    self.postMessage({
      action: 'result',
      requestId,
      input,
      indent,
      minified,
      isValid: true,
      flatRows: flattenJson(parsedJson),
      formattedString: JSON.stringify(parsedJson, null, minified ? undefined : indent),
      needsFix: false,
      repairPreview: null,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    let repairPreview: string | null = null;
    try {
      const repaired = repairJson(input);
      JSON.parse(repaired);
      repairPreview = repaired;
    } catch {
      repairPreview = null;
    }

    self.postMessage({
      action: 'result',
      requestId,
      input,
      indent,
      minified,
      isValid: false,
      flatRows: [],
      formattedString: '',
      errorMessage,
      ...getErrorLocation(errorMessage, input),
      needsFix: repairPreview !== null,
      repairPreview,
    });
  }
};
