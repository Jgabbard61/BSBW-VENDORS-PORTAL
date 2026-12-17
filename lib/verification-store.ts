// Database-backed store for IO email verification codes. This used to be an
// in-memory Map, which broke in production: a send-code request and the
// verify-code request that follows it can land on different server
// instances/processes, which never share module-level memory. The DB makes
// this correct regardless of which instance handles either request.
import { prisma } from './db'

export async function setVerificationCode(token: string, code: string, email: string) {
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000)
  await prisma.io_verification_code.upsert({
    where: { token },
    create: { token, code, email, expires_at: expiresAt, attempts: 0 },
    update: { code, email, expires_at: expiresAt, attempts: 0 },
  })
}

export async function verifyCode(token: string, code: string): Promise<{ valid: boolean; error?: string }> {
  const entry = await prisma.io_verification_code.findUnique({ where: { token } })
  if (!entry) {
    return { valid: false, error: 'No verification code found. Please request a new code.' }
  }

  if (entry.expires_at.getTime() < Date.now()) {
    await prisma.io_verification_code.delete({ where: { token } }).catch(() => {})
    return { valid: false, error: 'Verification code has expired. Please request a new code.' }
  }

  if (entry.attempts >= 5) {
    await prisma.io_verification_code.delete({ where: { token } }).catch(() => {})
    return { valid: false, error: 'Too many attempts. Please request a new code.' }
  }

  if (entry.code !== code) {
    await prisma.io_verification_code.update({ where: { token }, data: { attempts: { increment: 1 } } })
    return { valid: false, error: 'Invalid verification code.' }
  }

  // Code is valid - mark as used
  await prisma.io_verification_code.delete({ where: { token } }).catch(() => {})
  return { valid: true }
}

export async function getVerificationEmail(token: string): Promise<string | null> {
  const entry = await prisma.io_verification_code.findUnique({ where: { token } })
  return entry?.email ?? null
}
