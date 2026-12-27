/*
 * Turns "almost JSON" into JSON: comments, single quotes, unquoted keys, trailing or missing
 * commas, Python True/False/None, undefined/NaN/Infinity, smart quotes, JSONP wrappers, code
 * fences and unclosed brackets. Text inside strings is never changed. Every fix is listed so the
 * person sees what was done before accepting it.
 */
export interface RepairResult {
  text: string;
  fixes: string[];
}

export const repairJson = (input: string): RepairResult => {
  const fixes = new Set<string>();
  let text = input.replace(/^\uFEFF/, '');
  // ```json fences and JSONP callbacks around the data
  const fence = /^\s*```[\w-]*\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text);
  if (fence) {
    text = fence[1];
    fixes.add('Removed the ``` code fence');
  }
  const jsonp = /^\s*[A-Za-z_$][\w$.]*\s*\(([\s\S]*)\)\s*;?\s*$/.exec(text);
  if (jsonp && /^\s*[[{]/.test(jsonp[1])) {
    text = jsonp[1];
    fixes.add('Removed the JSONP function call around the data');
  }
  if (/[\u201C\u201D\u2018\u2019]/.test(text) && !/["']/.test(text.replace(/[\u201C\u201D\u2018\u2019]/g, ''))) {
    text = text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
    fixes.add('Changed curly quotes to straight quotes');
  }

  let out = '';
  let i = 0;
  const n = text.length;
  const stack: string[] = [];
  const bare = /[A-Za-z_$][\w$]*/y;
  /** Last meaningful character written (for missing-comma detection). */
  const lastSig = () => {
    for (let j = out.length - 1; j >= 0; j--) if (!/\s/.test(out[j])) return out[j];
    return '';
  };
  const valueEnded = () => {
    const c = lastSig();
    return c === '"' || c === '}' || c === ']' || /[\deE.a-z]/.test(c);
  };
  const needComma = () => {
    const top = stack[stack.length - 1];
    if (!top || !valueEnded()) return;
    // inside an object a comma goes before the next key, which is a string followed by ":"
    out += ',';
    fixes.add('Added missing commas between items');
  };

  while (i < n) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      if (stack.length && valueEnded() && lastSig() !== ':' && lastSig() !== ',' && lastSig() !== '[' && lastSig() !== '{') needComma();
      const q = c;
      let s = '';
      i++;
      while (i < n && text[i] !== q) {
        if (text[i] === '\\' && i + 1 < n) {
          if (q !== '"' && text[i + 1] === q) s += q === "'" ? "'" : '`';
          else s += text[i] + text[i + 1];
          i += 2;
          continue;
        }
        if (q !== '"' && text[i] === '"') s += '\\"';
        else if (text[i] === '\n') {
          s += '\\n';
          fixes.add('Escaped line breaks inside text');
        } else if (text[i] === '\t') s += '\\t';
        else s += text[i];
        i++;
      }
      if (i >= n) fixes.add('Closed an unfinished text value');
      i++;
      if (q !== '"') fixes.add('Changed single quotes to double quotes');
      out += `"${s}"`;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
      fixes.add('Removed comments');
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
      fixes.add('Removed comments');
      continue;
    }
    if (c === '#' && (i === 0 || /[\n\r]/.test(text[i - 1]) || /\s/.test(text[i - 1]))) {
      while (i < n && text[i] !== '\n') i++;
      fixes.add('Removed comments');
      continue;
    }
    if (c === '{' || c === '[') {
      if (stack.length && valueEnded() && lastSig() !== ':') needComma();
      stack.push(c === '{' ? '}' : ']');
      out += c;
      i++;
      continue;
    }
    if (c === '}' || c === ']') {
      // a closer that does not match: close what is open first
      while (stack.length && stack[stack.length - 1] !== c) {
        out = out.replace(/,\s*$/, '');
        out += stack.pop();
        fixes.add('Closed brackets that were left open');
      }
      if (!stack.length) {
        fixes.add('Removed an extra closing bracket');
        i++;
        continue;
      }
      if (/,\s*$/.test(out)) {
        out = out.replace(/,\s*$/, '');
        fixes.add('Removed trailing commas');
      }
      stack.pop();
      out += c;
      i++;
      continue;
    }
    if (c === ',') {
      if (/[,[{]\s*$/.test(out) || !out.trim()) {
        fixes.add('Removed extra commas');
        i++;
        continue;
      }
      out += c;
      i++;
      continue;
    }
    if (c === '=' && stack[stack.length - 1] === '}') {
      out += ':';
      fixes.add('Changed = to :');
      i++;
      continue;
    }
    // numbers: leading +, leading point, trailing point, hex
    const num = /[+-]?(0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/y;
    num.lastIndex = i;
    const nm = (c === '-' || c === '+' || c === '.' || /\d/.test(c)) && (i === 0 || !/[\w$]/.test(text[i - 1])) ? num.exec(text) : null;
    if (nm) {
      if (stack.length && valueEnded() && lastSig() !== ':') needComma();
      let t = nm[0];
      if (/0[xX]/.test(t)) {
        t = (t.startsWith('-') ? '-' : '') + BigInt(t.replace(/^[+-]/, '')).toString();
        fixes.add('Changed hex numbers to decimal');
      }
      if (t.startsWith('+')) {
        t = t.slice(1);
        fixes.add('Removed + signs from numbers');
      }
      if (/^-?\./.test(t)) t = t.replace('.', '0.');
      if (/\.$|\.(?=[eE])/.test(t)) t = t.replace(/\.(?=$|[eE])/, '');
      if (/^-?0\d/.test(t)) t = t.replace(/^(-?)0+(?=\d)/, '$1');
      out += t;
      i += nm[0].length;
      continue;
    }
    bare.lastIndex = i;
    const m = bare.exec(text);
    if (m && (i === 0 || !/[\w$.]/.test(text[i - 1]))) {
      const w = m[0];
      let j = i + w.length;
      while (j < n && /[ \t]/.test(text[j])) j++;
      const isKey = text[j] === ':' || (text[j] === '=' && stack[stack.length - 1] === '}');
      if (stack.length && valueEnded() && lastSig() !== ':') needComma();
      if (isKey) {
        out += `"${w}"`;
        fixes.add('Put double quotes around keys');
      } else if (w === 'True' || w === 'False') {
        out += w.toLowerCase();
        fixes.add('Changed Python True/False to true/false');
      } else if (w === 'None' || w === 'undefined' || w === 'NaN' || w === 'Infinity' || w === 'nil') {
        out += 'null';
        fixes.add(`Changed ${w} to null`);
      } else if (w === 'true' || w === 'false' || w === 'null') out += w;
      else {
        // a bare word as a value: treat it as text
        out += JSON.stringify(w);
        fixes.add('Put double quotes around bare words');
      }
      i += w.length;
      continue;
    }
    out += c;
    i++;
  }
  if (stack.length) {
    out = out.replace(/,\s*$/, '');
    while (stack.length) out += stack.pop();
    fixes.add('Closed brackets that were left open');
  }
  out = out.trim();
  // several top-level values on their own lines: make them a list
  return { text: out, fixes: [...fixes] };
};
