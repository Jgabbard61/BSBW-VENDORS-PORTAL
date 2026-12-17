import { execSync } from 'child_process'
import path from 'path'

// Runs once before the test run / webServer starts. Generates a local Prisma
// Client without touching the committed prisma/schema.prisma (see
// scripts/generate-test-prisma-client.js for why).
export default function globalSetup() {
  console.log('>>> GLOBAL SETUP RUNNING <<<')
  execSync('node scripts/generate-test-prisma-client.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  })
}
