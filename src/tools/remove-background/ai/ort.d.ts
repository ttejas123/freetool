// onnxruntime-web ships these typings, but its package.json "exports" map hides them from
// TypeScript's "bundler" resolution; declare the entry points used here.
declare module 'onnxruntime-web' {
  export * from 'onnxruntime-common';
}
declare module 'onnxruntime-web/wasm' {
  export * from 'onnxruntime-common';
}
declare module 'onnxruntime-web/webgpu' {
  export * from 'onnxruntime-common';
}
