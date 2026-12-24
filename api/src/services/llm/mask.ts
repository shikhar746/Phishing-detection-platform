// Hides private details in a message before it is sent to the AI model.
// Wording, amounts and link addresses stay, because the model needs them.
// Pattern-based, so it lowers the risk of leaking details; it can't catch
// everything (names and postal addresses, for example, are left alone).

const URL_WITH_DETAILS = /\b(?:[a-z][a-z\d+.-]{0,20}:\/\/|www\.)[^\s<>"']+/gi

// "https://bank.com@evil.tk" is a phishing trick, not an email address
const NOT_IN_LINK = String.raw`(?<!:\/\/[\w.%+-]{0,64})`
const EMAIL = new RegExp(String.raw`${NOT_IN_LINK}\b[\w.%+-]{1,64}@(?:[a-z\d-]{1,63}\.)+[a-z]{2,24}\b`, 'gi')
// like an email address, but the part after @ has no dot: name@okaxis
const UPI_ID = new RegExp(String.raw`${NOT_IN_LINK}\b[\w.-]{2,64}@[a-z][a-z\d]{1,30}\b`, 'gi')

const CURRENCY = String.raw`(?:₹|\$|€|£|\brs\.?|\binr|\busd)\s?`
const NOT_AN_AMOUNT = String.raw`(?<!\d|\d[.,]|${CURRENCY})`

// nine or more digits, optionally grouped: "98765 43210", "(415) 555-2671", "4111-1111-…"
const LONG_NUMBER = new RegExp(String.raw`${NOT_AN_AMOUNT}(?:\+|\()?\d(?:\)?[ .-]?\(?\d){8,}`, 'gi')

const CODE_WORD = String.raw`\b(?:otp|cvv|pin|mpin|passcode|password|code)\b`
const CODE_AFTER_WORD = new RegExp(String.raw`(${CODE_WORD}[^\d\n₹$]{0,30})${NOT_AN_AMOUNT}\d(?:[ -]?\d){2,7}(?!\d)`, 'gi')
const CODE_BEFORE_WORD = new RegExp(String.raw`${NOT_AN_AMOUNT}\b\d(?:[ -]?\d){2,7}(?=\s+(?:is|as)\b[^\d\n]{0,30}${CODE_WORD})`, 'gi')
// most one-time codes have six digits, so hide those even without a telling word
const SIX_DIGITS = new RegExp(String.raw`${NOT_AN_AMOUNT}\b\d{6}\b(?![.,]\d)`, 'gi')

/** The Luhn checksum every payment card number passes. */
function isCardNumber(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false
  const sum = [...digits].reverse().reduce((total, d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1)
    return total + (n > 9 ? n - 9 : n)
  }, 0)
  return sum % 10 === 0
}

function maskLongNumber(match: string): string {
  const digits = match.replace(/\D/g, '')
  if (isCardNumber(digits)) return '[CARD]'
  // "+…", ten digits, or ten digits after a 0, 1 or 91 prefix
  if (match.startsWith('+') || /^(?:0|1|91)?\d{10}$/.test(digits)) return '[PHONE]'
  return '[ACCOUNT]'
}

export function maskPrivateDetails(text: string): string {
  return text
    // reset tokens, emails and ids usually sit after the "?" or "#"
    .replace(URL_WITH_DETAILS, (url) => url.replace(/[?#].*$/, '?[HIDDEN]'))
    .replace(EMAIL, '[EMAIL]')
    .replace(UPI_ID, '[UPI]')
    .replace(LONG_NUMBER, maskLongNumber)
    .replace(CODE_AFTER_WORD, '$1[CODE]')
    .replace(CODE_BEFORE_WORD, '[CODE]')
    .replace(SIX_DIGITS, '[CODE]')
}
