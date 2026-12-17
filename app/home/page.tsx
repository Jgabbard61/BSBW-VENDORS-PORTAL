import { redirect } from 'next/navigation'

// "/home" was never a real route — the actual landing page lives at "/".
// This just saves anyone who types /home from hitting a 404.
export default function HomeRedirect() {
  redirect('/')
}
