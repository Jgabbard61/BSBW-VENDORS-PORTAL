// Generates a local Prisma Client for running tests, without ever touching the
// committed prisma/schema.prisma — that file's `output` is a hardcoded path on
// the production box and is shared across 3 repos ("only edit with explicit user
// consent"). This derives a throwaway copy with the output repointed to the
// project's own node_modules, generates from that, then deletes the copy.
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

const schemaPath = path.join(__dirname, '..', 'prisma', 'schema.prisma')
const tmpSchemaPath = path.join(__dirname, '..', 'prisma', '.schema.local-test.prisma')

const original = fs.readFileSync(schemaPath, 'utf8')
const patched = original.replace(/output\s*=\s*".*?"/, 'output = "../node_modules/.prisma/client"')
if (patched === original) {
  throw new Error('Could not find an `output = "..."` line in prisma/schema.prisma to patch')
}

fs.writeFileSync(tmpSchemaPath, patched)
try {
  execSync(`npx prisma generate --schema "${tmpSchemaPath}"`, {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  })
} finally {
  fs.unlinkSync(tmpSchemaPath)
}
