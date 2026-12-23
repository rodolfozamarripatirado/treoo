declare module 'mammoth' {
  const mammoth: {
    extractRawText(input: { buffer: Buffer }): Promise<{ value: string; messages: unknown[] }>;
  };
  export default mammoth;
}

declare module 'word-extractor' {
  export default class WordExtractor {
    extract(input: Buffer): Promise<{ getBody(): string }>;
  }
}
