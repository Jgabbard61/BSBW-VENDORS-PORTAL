import { DM_Sans, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { Providers } from '@/components/providers'
import { Toaster } from '@/components/ui/sonner'
import { ChunkLoadErrorHandler } from '@/components/chunk-load-error-handler'
import { getAppUrl } from '@/lib/app-url'

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-sans' })
const jakartaSans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-display' })
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' })

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  // Unlike the email call sites, this can't throw on a missing URL - it would
  // take down every single page render, not just one notification. Falls back
  // to localhost only for genuinely unconfigured local dev.
  let baseUrl = 'http://localhost:3000'
  try {
    baseUrl = getAppUrl()
  } catch {}
  return {
    title: 'BSBW Inc - Vendor Portal',
    description: 'Apply to become a BSBW Inc vendor partner. Browse campaigns and submit your application.',
    metadataBase: new URL(baseUrl),
    icons: {
      icon: '/bsbw-icon.png',
      shortcut: '/bsbw-icon.png',
    },
    openGraph: {
      title: 'BSBW Inc - Vendor Portal',
      description: 'Apply to become a BSBW Inc vendor partner.',
      images: [{ url: '/og-image.png' }],
    },
  }
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head></head>
      <body className={`${dmSans.variable} ${jakartaSans.variable} ${jetbrainsMono.variable} font-sans`}>
        <Providers>
          <ThemeProvider
            attribute="class"
            defaultTheme="light"
            enableSystem={false}
            disableTransitionOnChange
          >
            {children}
            <Toaster />
            <ChunkLoadErrorHandler />
          </ThemeProvider>
        </Providers>
      </body>
    </html>
  )
}
