import { parseCaptions, serializeCaptions } from '../src/captions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
test('Korean SRT and WebVTT frame roundtrip with CRLF and multiline captions', () => {
  const parsed = parseCaptions('\uFEFF1\r\n00:00:07,000 --> 00:00:09,000\r\n컷 너머의 소리\r\nA & B')
  assert.equal(parsed[0].text, '컷 너머의 소리\nA & B')
  for (const fmt of ['srt', 'vtt']) {
    const many = Array.from({ length: 300 }, (_, i) => ({
      ...parsed[0],
      start: 108000 + i * 60 + (i % 30),
      len: 29,
    }))
    const output = parseCaptions(serializeCaptions(many, fmt))
    assert.deepEqual(
      output.map((x) => [x.start, x.len, x.text]),
      many.map((x) => [x.start, x.len, x.text]),
    )
  }
})
test('WebVTT cue settings and malformed captions', () => {
  assert.equal(parseCaptions('WEBVTT\n\n00:02.300 --> 00:03.000 align:start\n산')[0].start, 69)
  assert.throws(() => parseCaptions('1\n00:01.000 --> 00:00.200\n산'))
})
