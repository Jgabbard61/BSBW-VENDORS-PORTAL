import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }
        try {
          const vendor = await prisma.vendor_profile.findFirst({
            where: { email: { equals: credentials.email, mode: 'insensitive' } },
          })
          if (!vendor || !vendor.password_hash) {
            console.error('Vendor auth: no portal account for email:', credentials.email)
            return null
          }
          const isValid = await bcrypt.compare(credentials.password, vendor.password_hash)
          if (!isValid) {
            console.error('Vendor auth: invalid password for email:', credentials.email)
            return null
          }
          return {
            id: vendor.id,
            email: vendor.email,
            name: vendor.company_name,
            role: vendor.role,
          }
        } catch (error) {
          console.error('Vendor auth error:', error)
          return null
        }
      },
    }),
  ],
  session: {
    strategy: 'jwt',
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id
        token.role = (user as any)?.role
      }
      return token
    },
    async session({ session, token }) {
      if (session?.user) {
        session.user.id = token.id as string
        session.user.role = token?.role as string
      }
      return session
    },
  },
  pages: {
    signIn: '/login',
  },
}
