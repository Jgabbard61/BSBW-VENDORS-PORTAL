// This app's own public URL, used to build absolute links in emails (and page
// metadata). process.env.NEXTAUTH_URL ?? '' silently produced relative/broken
// links like "http://sign-io/..." whenever NEXTAUTH_URL wasn't set - this
// throws instead, so a missing URL fails loudly at the call site rather than
// shipping a broken link to a vendor.
export function getAppUrl(): string {
  if (process.env.NEXTAUTH_URL) return process.env.NEXTAUTH_URL
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  throw new Error('getAppUrl(): neither NEXTAUTH_URL nor VERCEL_PROJECT_PRODUCTION_URL is set - cannot build an absolute app URL')
}
