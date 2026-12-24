import { describe, expect, it } from 'vitest'
import { maskPrivateDetails as mask } from '../src/services/llm/mask.js'

describe('maskPrivateDetails', () => {
  it.each([
    ['Call 9876543210 now', 'Call [PHONE] now'],
    ['Call +91 98765 43210 now', 'Call [PHONE] now'],
    ['Call (415) 555-2671 now', 'Call [PHONE] now'],
    ['Write to priya.nair@example.co.in.', 'Write to [EMAIL].'],
    ['Pay to priya@okaxis.', 'Pay to [UPI].'],
    ['Pay 9876543210@paytm now', 'Pay [UPI] now'],
    ['Card 4111 1111 1111 1111 was used', 'Card [CARD] was used'],
    ['A/c 123456789012 debited', 'A/c [ACCOUNT] debited'],
    ['Your OTP is 4829.', 'Your OTP is [CODE].'],
    ['4829 is your one-time password', '[CODE] is your one-time password'],
    ['CVV: 123', 'CVV: [CODE]'],
    ['Enter 482913 to continue', 'Enter [CODE] to continue'],
    ['Rs 500 9876543210', 'Rs 500 [PHONE]'],
    ['OTP 482913 for Rs 1,250', 'OTP [CODE] for Rs 1,250'],
  ])('%s', (input, expected) => expect(mask(input)).toBe(expected))

  it('keeps link addresses but hides what may identify the reader', () => {
    expect(mask('Reset: https://example.com/reset?token=abc123&u=me@example.com now')).toBe('Reset: https://example.com/reset?[HIDDEN] now')
    expect(mask('upi://pay?pa=shop@ybl')).toBe('upi://pay?[HIDDEN]')
    expect(mask('Go to https://www.google.com@evil.tk/x')).toBe('Go to https://www.google.com@evil.tk/x')
  })

  it.each(['Pay ₹499 to confirm your job', 'You won Rs. 250000 today', 'Prize of ₹10,00,000', 'Aapka KYC expire ho gaya hai'])(
    'leaves "%s" readable',
    (text) => expect(mask(text)).toBe(text),
  )

  it('hides too much rather than too little', () => {
    expect(mask('Code of conduct, 2026 edition')).toBe('Code of conduct, [CODE] edition')
  })

  it('stays fast on long, awkward input', () => {
    const start = Date.now()
    for (const part of ['a.', '1 ', 'a', '1', 'otp ', 'a@', '://a']) mask(part.repeat(Math.floor(20_000 / part.length)))
    expect(Date.now() - start).toBeLessThan(2000)
  })
})
