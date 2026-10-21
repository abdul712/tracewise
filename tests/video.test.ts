import { describe, expect, it } from 'vitest'
import { jpegSize } from '../src/main/recorder/jpeg'

describe('jpegSize', () => {
  it('reads width and height from the SOF marker', () => {
    // Minimal JPEG header: SOI, APP0 (len 16), SOF0 with 2x3 size.
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0), 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x03, 0x00, 0x02, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(jpegSize(buf)).toEqual({ width: 2, height: 3 })
  })
})
