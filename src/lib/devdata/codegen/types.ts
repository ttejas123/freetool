import type { Naming } from './model';
import type { Draft } from '../schema/infer';

export interface GenOptions {
  rootName: string;
  /** Field naming; 'auto' uses each language's usual style and maps it to the JSON key. */
  naming: Naming | 'auto';
  optional: 'detect' | 'all' | 'none';
  /** TypeScript: interface or type. */
  tsStyle?: 'interface' | 'type';
  readonly?: boolean;
  /** Zod: reject unknown keys. */
  strict?: boolean;
  /** Java: classes with getters/setters, or records. */
  javaStyle?: 'class' | 'record';
  /** Package / namespace / module for languages that use one. */
  pkg?: string;
  draft?: Draft;
}

export const defaultGenOptions = (): GenOptions => ({ rootName: 'Root', naming: 'auto', optional: 'detect', tsStyle: 'interface', javaStyle: 'class', draft: '2020-12' });
