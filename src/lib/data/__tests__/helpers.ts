export { Decimal, show, type Value } from '../value';
import { makeStruct } from '../types';
import type { Value } from '../value';
export const makeStructFrom = (o: Record<string, Value>) => makeStruct(Object.entries(o));
