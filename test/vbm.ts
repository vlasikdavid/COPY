import { deflateSync } from 'node:zlib'

/** Складає файл .vbm для тестів. */
export function makeVbm(book: string, songs: { title: string; author: string; number: string; parts: [string, string][] }[]): Buffer {
  const u32 = (n: number): Buffer => {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(n)
    return b
  }
  const str = (s: string): Buffer => {
    const n = Buffer.alloc(2)
    n.writeUInt16LE(s.length)
    return Buffer.concat([n, Buffer.from(s, 'utf16le')])
  }
  const body = Buffer.concat([
    str(book), str('П'), u32(0), str(''), u32(songs.length),
    ...songs.flatMap((s) => [
      str(s.title), str(''), str(s.author), u32(0), str(`$TUNE$=\r\n$ID$=${s.number}\r\n`), u32(s.parts.length),
      ...s.parts.flatMap(([name, text]) => [str(name), str(text), u32(0)])
    ]),
    u32(0)
  ])
  const packed = deflateSync(body)
  return Buffer.concat([
    Buffer.from('VisioBibleModule'), u32(258), u32(packed.length), u32(body.length), u32(1), Buffer.from([0, 2]), Buffer.alloc(38),
    str('П'), str(book), u32(0), packed, u32(0)
  ])
}
