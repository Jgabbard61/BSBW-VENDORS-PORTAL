import { withAuth } from 'next-auth/middleware'

// Only the vendor dashboard is gated — the public application/status/sign-io
// flows under '/' must stay reachable without a login.
export default withAuth({
  pages: {
    signIn: '/login',
  },
})

export const config = {
  matcher: ['/portal/:path*'],
}
