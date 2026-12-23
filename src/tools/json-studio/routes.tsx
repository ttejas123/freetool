'use client';

/* Route entries: the same studio, opened on the panel and view each page is about. */
import JsonStudio from './JsonStudio';

export const JsonFormatterRoute = () => <JsonStudio panel="format" view="tree" />;
export const JsonViewerRoute = () => <JsonStudio panel="file" view="tree" />;
export const JsonCompareRoute = () => <JsonStudio panel="compare" view="result" />;
export const JsonSchemaRoute = () => <JsonStudio panel="schema" view="result" />;
export const JsonQueryRoute = () => <JsonStudio panel="query" view="result" />;
export const JsonToCodeRoute = () => <JsonStudio panel="code" view="result" codeTarget="typescript" />;
export const JsonTransformRoute = () => <JsonStudio panel="transform" view="result" />;
export const JsonConverterRoute = () => <JsonStudio panel="convert" view="result" />;
