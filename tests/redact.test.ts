import { describe, expect, it } from 'vitest'
import { REDACTED, redactDeep, redactText } from '../src/shared/redact'

describe('redactText', () => {
  it('masks bearer tokens, JWTs and API keys', () => {
    expect(redactText('Authorization: Bearer abcdefghijklmnop')).toBe(`Authorization: Bearer ${REDACTED}`)
    expect(redactText('token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdefghijklmnop')).toBe(`token ${REDACTED}`)
    expect(redactText('key sk-ant-api03-abcdefghijklmnopqrstuv')).toBe(`key ${REDACTED}`)
  })

  it('masks secrets in URLs and JSON', () => {
    expect(redactText('GET /cb?code=xyz123&state=1')).toBe(`GET /cb?code=${REDACTED}&state=1`)
    expect(redactText('{"password":"hunter2","user":"a"}')).toBe(`{"password":"${REDACTED}","user":"a"}`)
  })

  it('masks Luhn-valid card numbers only', () => {
    expect(redactText('card 4242 4242 4242 4242 ok')).toBe(`card ${REDACTED} ok`)
    expect(redactText('order 1234567890123')).toBe('order 1234567890123')
  })

  it('masks emails unless disabled', () => {
    expect(redactText('contact qa@example.com')).toBe(`contact ${REDACTED}`)
    expect(redactText('contact qa@example.com', { emails: false })).toBe('contact qa@example.com')
  })

  it('masks known secret literals and custom regex rules', () => {
    expect(redactText('typed s3cretpass', { secrets: ['s3cretpass'] })).toBe(`typed ${REDACTED}`)
    expect(redactText('tenant ACME-991', { rules: [{ kind: 'regex', value: 'ACME-\\d+' }] })).toBe(`tenant ${REDACTED}`)
  })

  it('ignores invalid user regexes', () => {
    expect(redactText('hello', { rules: [{ kind: 'regex', value: '([' }] })).toBe('hello')
  })
})

describe('redactDeep', () => {
  it('redacts nested strings', () => {
    expect(redactDeep({ a: ['Bearer abcdefghijklmnop'], n: 1 })).toEqual({ a: [`Bearer ${REDACTED}`], n: 1 })
  })
})
