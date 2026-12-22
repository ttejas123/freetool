// The minified build is used in the page because webpack cannot wrap the plain pdf.mjs bundle.
declare module 'pdfjs-dist/build/pdf.min.mjs' {
  export * from 'pdfjs-dist';
}
