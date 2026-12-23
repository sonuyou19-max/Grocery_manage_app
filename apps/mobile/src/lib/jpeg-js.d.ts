/** The reading half alone. The package's own types describe only the pair. */
declare module 'jpeg-js/lib/decoder' {
  export default function decode(
    jpeg: Uint8Array,
    options: { useTArray: true; formatAsRGBA: boolean },
  ): { data: Uint8Array; width: number; height: number };
}
