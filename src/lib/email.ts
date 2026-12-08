// Email format check shared by sign-up, sign-in, password reset and adding friends.
// The database enforces the same rule on new accounts (supabase/email_validation.sql);
// keep the two in step. A valid format doesn't prove the mailbox exists: that is
// what Supabase's confirmation email is for.

// local@domain.tld: no spaces, one @, dot-separated domain labels, a letters-only TLD of 2+.
const EMAIL_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/

export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase()
}

/** Returns an error message to show, or null when the address is fine. */
export function emailError(value: string): string | null {
  const email = normaliseEmail(value)
  if (!email) return 'Enter your email address.'
  const local = email.split('@')[0] ?? ''
  if (
    email.length > 254 || local.length > 64 || !EMAIL_PATTERN.test(email) ||
    local.startsWith('.') || local.endsWith('.') || email.includes('..')
  ) {
    return 'Enter a valid email address, like name@example.com.'
  }
  return null
}
