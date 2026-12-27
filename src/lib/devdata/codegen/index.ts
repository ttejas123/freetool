/*
 * The code generator registry: every target language with its file extension, editor language,
 * the usual field naming and what it needs to compile. All targets read the same model.
 */
import type { Value } from '../value';
import { buildModel, type Model } from './model';
import { cpp, csharp, dart, go, java, kotlin, objc, rust, swift } from './targets/typed';
import { crystal, elm, haskell, pike, pydantic, python, ruby } from './targets/dynamic';
import { flow, mongoose, nestDto, propTypes, typescript, zod3, zod4 } from './targets/js';
import { graphql, jsonSchema, mysql, openapi, postgres, prisma } from './targets/schemas';
import { defaultGenOptions, type GenOptions } from './types';

export type { GenOptions } from './types';
export { defaultGenOptions };

export type TargetGroup = 'TypeScript & JavaScript' | 'Backend' | 'Mobile' | 'Functional & scripting' | 'Schemas & databases';

export interface CodeTarget {
  id: string;
  name: string;
  group: TargetGroup;
  ext: string;
  /** Monaco language id. */
  lang: string;
  /** Library or tool the code expects (shown under the result). */
  needs?: string;
  /** Options this target reads. */
  options?: ('tsStyle' | 'readonly' | 'strict' | 'javaStyle' | 'pkg' | 'draft')[];
  gen: (m: Model, o: GenOptions, doc: Value) => string;
}

export const CODE_TARGETS: CodeTarget[] = [
  { id: 'typescript', name: 'TypeScript', group: 'TypeScript & JavaScript', ext: 'ts', lang: 'typescript', options: ['tsStyle', 'readonly'], gen: typescript },
  { id: 'zod3', name: 'Zod 3', group: 'TypeScript & JavaScript', ext: 'ts', lang: 'typescript', needs: 'zod@3', options: ['strict'], gen: zod3 },
  { id: 'zod4', name: 'Zod 4', group: 'TypeScript & JavaScript', ext: 'ts', lang: 'typescript', needs: 'zod@4', options: ['strict'], gen: zod4 },
  { id: 'proptypes', name: 'PropTypes', group: 'TypeScript & JavaScript', ext: 'js', lang: 'javascript', needs: 'prop-types', gen: propTypes },
  { id: 'flow', name: 'Flow', group: 'TypeScript & JavaScript', ext: 'js', lang: 'javascript', needs: 'flow-bin', gen: flow },
  { id: 'nestjs', name: 'NestJS DTO', group: 'TypeScript & JavaScript', ext: 'ts', lang: 'typescript', needs: 'class-validator, class-transformer', gen: nestDto },
  { id: 'mongoose', name: 'Mongoose', group: 'TypeScript & JavaScript', ext: 'ts', lang: 'typescript', needs: 'mongoose', gen: mongoose },
  { id: 'java', name: 'Java', group: 'Backend', ext: 'java', lang: 'java', needs: 'Jackson (jackson-databind)', options: ['javaStyle', 'pkg'], gen: java },
  { id: 'kotlin', name: 'Kotlin', group: 'Backend', ext: 'kt', lang: 'kotlin', needs: 'kotlinx.serialization', options: ['pkg'], gen: kotlin },
  { id: 'csharp', name: 'C#', group: 'Backend', ext: 'cs', lang: 'csharp', needs: 'System.Text.Json (.NET 6+)', options: ['pkg'], gen: csharp },
  { id: 'go', name: 'Go', group: 'Backend', ext: 'go', lang: 'go', options: ['pkg'], gen: go },
  { id: 'rust', name: 'Rust', group: 'Backend', ext: 'rs', lang: 'rust', needs: 'serde, serde_json', gen: rust },
  { id: 'cpp', name: 'C++', group: 'Backend', ext: 'hpp', lang: 'cpp', needs: 'nlohmann/json, C++17', options: ['pkg'], gen: cpp },
  { id: 'python', name: 'Python', group: 'Backend', ext: 'py', lang: 'python', needs: 'Python 3.8+ (dataclasses)', gen: python },
  { id: 'pydantic', name: 'Pydantic', group: 'Backend', ext: 'py', lang: 'python', needs: 'pydantic 2', gen: pydantic },
  { id: 'swift', name: 'Swift', group: 'Mobile', ext: 'swift', lang: 'swift', needs: 'Codable (Foundation)', gen: swift },
  { id: 'dart', name: 'Dart', group: 'Mobile', ext: 'dart', lang: 'dart', needs: 'Dart 3 (null safety)', gen: dart },
  { id: 'objc', name: 'Objective-C', group: 'Mobile', ext: 'm', lang: 'objective-c', options: ['pkg'], gen: objc },
  { id: 'ruby', name: 'Ruby', group: 'Functional & scripting', ext: 'rb', lang: 'ruby', gen: ruby },
  { id: 'crystal', name: 'Crystal', group: 'Functional & scripting', ext: 'cr', lang: 'ruby', needs: 'JSON::Serializable', gen: crystal },
  { id: 'elm', name: 'Elm', group: 'Functional & scripting', ext: 'elm', lang: 'plaintext', needs: 'NoRedInk/elm-json-decode-pipeline', options: ['pkg'], gen: elm },
  { id: 'haskell', name: 'Haskell', group: 'Functional & scripting', ext: 'hs', lang: 'plaintext', needs: 'aeson, scientific, text', options: ['pkg'], gen: haskell },
  { id: 'pike', name: 'Pike', group: 'Functional & scripting', ext: 'pike', lang: 'plaintext', needs: 'Standards.JSON', gen: pike },
  { id: 'jsonschema', name: 'JSON Schema', group: 'Schemas & databases', ext: 'json', lang: 'json', options: ['draft'], gen: jsonSchema },
  { id: 'openapi', name: 'OpenAPI 3.1', group: 'Schemas & databases', ext: 'yaml', lang: 'yaml', gen: openapi },
  { id: 'graphql', name: 'GraphQL', group: 'Schemas & databases', ext: 'graphql', lang: 'graphql', gen: graphql },
  { id: 'prisma', name: 'Prisma', group: 'Schemas & databases', ext: 'prisma', lang: 'plaintext', gen: prisma },
  { id: 'postgres', name: 'PostgreSQL', group: 'Schemas & databases', ext: 'sql', lang: 'sql', gen: postgres },
  { id: 'mysql', name: 'MySQL', group: 'Schemas & databases', ext: 'sql', lang: 'mysql', gen: mysql },
];

export const targetById = (id: string) => CODE_TARGETS.find((t) => t.id === id);

export interface GenResult {
  code: string;
  notes: string[];
  target: CodeTarget;
}

export const generateCode = (doc: Value, targetId: string, opts: Partial<GenOptions> = {}): GenResult => {
  const target = targetById(targetId);
  if (!target) throw new Error(`Unknown language ${targetId}`);
  const o: GenOptions = { ...defaultGenOptions(), ...opts };
  o.rootName = (o.rootName || 'Root').replace(/[^A-Za-z0-9_]/g, '') || 'Root';
  if (/^\d/.test(o.rootName)) o.rootName = `T${o.rootName}`;
  const model = buildModel(doc, { rootName: o.rootName, optional: o.optional });
  return { code: target.gen(model, o, doc), notes: model.notes, target };
};
