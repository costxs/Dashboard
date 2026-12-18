declare module "utif" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Ifd = Record<string, any> & { width: number; height: number };
  const UTIF: {
    decode(buf: ArrayBuffer): Ifd[];
    decodeImage(buf: ArrayBuffer, ifd: Ifd): void;
    toRGBA8(ifd: Ifd): Uint8Array;
  };
  export default UTIF;
}
