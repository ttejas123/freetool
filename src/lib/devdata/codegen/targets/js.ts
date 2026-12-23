/* TypeScript, Flow, PropTypes, Zod 3 / 4, NestJS DTOs and Mongoose schemas. */
import { fieldName, isPlainKey, type Field, type Model, type TypeRef } from '../model';
import type { GenOptions } from '../types';

const key = (k: string) => (isPlainKey(k) ? k : JSON.stringify(k));

const tsType = (t: TypeRef, flow = false): string => {
  switch (t.k) {
    case 'prim':
      return t.p === 'integer' || t.p === 'number' ? 'number' : t.p === 'any' ? (flow ? 'mixed' : 'unknown') : t.p;
    case 'object':
      return t.name;
    case 'array': {
      const inner = tsType(t.of, flow);
      return flow ? `Array<${inner}>` : /[|&]/.test(inner) ? `(${inner})[]` : `${inner}[]`;
    }
    case 'union':
      return t.of.map((x) => tsType(x, flow)).join(' | ');
  }
};

/** Name of a field in code; keys are kept as in the JSON (JS reads them directly) unless renamed. */
const jsField = (f: Field, o: GenOptions) => (o.naming === 'keep' || o.naming === 'auto' ? key(f.json) : key(fieldName(f.json, o.naming)));

const bigNote = (m: Model) => (m.objects.some((ob) => ob.fields.some((f) => f.type.k === 'prim' && f.type.big)) ? '// Note: some integers are larger than Number.MAX_SAFE_INTEGER; JSON.parse rounds them. Read them as strings or with a lossless parser.\n\n' : '');

export const typescript = (m: Model, o: GenOptions): string => {
  const style = o.tsStyle ?? 'interface';
  const ro = o.readonly ? 'readonly ' : '';
  const defs = m.objects.map((ob) => {
    const body = ob.fields.map((f) => `  ${ro}${jsField(f, o)}${f.optional ? '?' : ''}: ${tsType(f.type)}${f.nullable ? ' | null' : ''};`).join('\n');
    return style === 'type' ? `export type ${ob.name} = {\n${body}\n};` : `export interface ${ob.name} {\n${body}\n}`;
  });
  if (m.root.k !== 'object') defs.push(`export type ${m.rootName} = ${tsType(m.root)}${m.rootNullable ? ' | null' : ''};`);
  return bigNote(m) + defs.join('\n\n') + '\n';
};

export const flow = (m: Model, o: GenOptions): string => {
  const defs = m.objects.map((ob) => {
    const body = ob.fields.map((f) => `  ${jsField(f, o)}${f.optional ? '?' : ''}: ${f.nullable ? '?' : ''}${tsType(f.type, true)},`).join('\n');
    return `export type ${ob.name} = {|\n${body}\n|};`;
  });
  if (m.root.k !== 'object') defs.push(`export type ${m.rootName} = ${m.rootNullable ? '?' : ''}${tsType(m.root, true)};`);
  return `// @flow\n\n${defs.join('\n\n')}\n`;
};

export const propTypes = (m: Model, o: GenOptions): string => {
  const pt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'integer' || t.p === 'number' ? 'PropTypes.number' : t.p === 'string' ? 'PropTypes.string' : t.p === 'boolean' ? 'PropTypes.bool' : 'PropTypes.any';
      case 'object':
        return `PropTypes.shape(${t.name}Shape)`;
      case 'array':
        return `PropTypes.arrayOf(${pt(t.of)})`;
      case 'union':
        return `PropTypes.oneOfType([${t.of.map(pt).join(', ')}])`;
    }
  };
  const defs = m.objects.map((ob) => {
    const body = ob.fields.map((f) => `  ${jsField(f, o)}: ${pt(f.type)}${f.optional || f.nullable ? '' : '.isRequired'},`).join('\n');
    return `export const ${ob.name}Shape = {\n${body}\n};`;
  });
  const root = m.root.k === 'object' ? `PropTypes.shape(${m.root.name}Shape)` : pt(m.root);
  return `import PropTypes from 'prop-types';\n\n${defs.join('\n\n')}\n\nexport const ${m.rootName}PropTypes = ${root};\n`;
};

const zod = (m: Model, o: GenOptions, v4: boolean): string => {
  const z = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        if (t.p === 'integer') return t.big ? 'z.union([z.number(), z.bigint()])' : v4 ? 'z.int()' : 'z.number().int()';
        return t.p === 'number' ? 'z.number()' : t.p === 'string' ? 'z.string()' : t.p === 'boolean' ? 'z.boolean()' : 'z.unknown()';
      case 'object':
        return `${t.name}Schema`;
      case 'array':
        return `z.array(${z(t.of)})`;
      case 'union':
        return `z.union([${t.of.map(z).join(', ')}])`;
    }
  };
  const strict = o.strict ? (v4 ? 'z.strictObject' : 'z.object') : 'z.object';
  const defs = m.objects.map((ob) => {
    const body = ob.fields.map((f) => `  ${jsField(f, o)}: ${z(f.type)}${f.nullable ? '.nullable()' : ''}${f.optional ? '.optional()' : ''},`).join('\n');
    return `export const ${ob.name}Schema = ${strict}({\n${body}\n})${o.strict && !v4 ? '.strict()' : ''};\nexport type ${ob.name} = z.infer<typeof ${ob.name}Schema>;`;
  });
  if (m.root.k !== 'object') defs.push(`export const ${m.rootName}Schema = ${z(m.root)}${m.rootNullable ? '.nullable()' : ''};\nexport type ${m.rootName} = z.infer<typeof ${m.rootName}Schema>;`);
  return `import ${v4 ? '* as z' : '{ z }'} from 'zod';\n\n${defs.join('\n\n')}\n`;
};
export const zod3 = (m: Model, o: GenOptions) => zod(m, o, false);
export const zod4 = (m: Model, o: GenOptions) => zod(m, o, true);

export const nestDto = (m: Model, o: GenOptions): string => {
  const used = new Set<string>(['IsOptional']);
  const deco = (t: TypeRef, each = false): string[] => {
    const e = each ? '{ each: true }' : '';
    switch (t.k) {
      case 'prim':
        if (t.p === 'string') return used.add('IsString'), [`@IsString(${e})`];
        if (t.p === 'integer') return used.add('IsInt'), [`@IsInt(${e})`];
        if (t.p === 'number') return used.add('IsNumber'), [`@IsNumber({}${each ? ', { each: true }' : ''})`];
        if (t.p === 'boolean') return used.add('IsBoolean'), [`@IsBoolean(${e})`];
        return [];
      case 'object':
        used.add('ValidateNested');
        return [`@ValidateNested(${e})`, `@Type(() => ${t.name}Dto)`];
      case 'array':
        used.add('IsArray');
        return ['@IsArray()', ...deco(t.of, true)];
      case 'union':
        return [];
    }
  };
  const dtoType = (t: TypeRef): string => (t.k === 'object' ? `${t.name}Dto` : t.k === 'array' ? `${dtoType(t.of)}[]` : t.k === 'union' ? t.of.map(dtoType).join(' | ') : tsType(t));
  const defs = m.objects.map((ob) => {
    const body = ob.fields
      .map((f) => {
        const d = deco(f.type);
        if (f.optional || f.nullable) d.unshift('@IsOptional()');
        return `${d.map((x) => `  ${x}\n`).join('')}  ${jsField(f, o)}${f.optional ? '?' : '!'}: ${dtoType(f.type)}${f.nullable ? ' | null' : ''};`;
      })
      .join('\n\n');
    return `export class ${ob.name}Dto {\n${body}\n}`;
  });
  const needType = m.objects.some((ob) => ob.fields.some((f) => JSON.stringify(f.type).includes('"object"')));
  const imports = `import { ${[...used].sort().join(', ')} } from 'class-validator';\n${needType ? "import { Type } from 'class-transformer';\n" : ''}`;
  return `${imports}\n${defs.join('\n\n')}\n`;
};

export const mongoose = (m: Model, o: GenOptions): string => {
  const mt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' || t.p === 'number' ? 'Number' : t.p === 'boolean' ? 'Boolean' : 'Schema.Types.Mixed';
      case 'object':
        return `${t.name.charAt(0).toLowerCase()}${t.name.slice(1)}Schema`;
      case 'array':
        return `[${mt(t.of)}]`;
      case 'union':
        return 'Schema.Types.Mixed';
    }
  };
  const defs = m.objects.map((ob, i) => {
    const isRoot = i === m.objects.length - 1 && m.root.k === 'object';
    const body = ob.fields.map((f) => `  ${jsField(f, o)}: ${f.optional || f.nullable || f.type.k === 'array' ? mt(f.type) : `{ type: ${mt(f.type)}, required: true }`},`).join('\n');
    return `const ${ob.name.charAt(0).toLowerCase()}${ob.name.slice(1)}Schema = new Schema({\n${body}\n}${isRoot ? '' : ', { _id: false }'});`;
  });
  const rootObj = m.root.k === 'object' ? m.root.name : m.root.k === 'array' && m.root.of.k === 'object' ? m.root.of.name : null;
  const model = rootObj ? `\n\nexport const ${rootObj}Model = model('${rootObj}', ${rootObj.charAt(0).toLowerCase()}${rootObj.slice(1)}Schema);` : '\n\n// The document is not an object or a list of objects, so no model was made.';
  return `import { Schema, model } from 'mongoose';\n\n${defs.join('\n\n')}${model}\n`;
};
