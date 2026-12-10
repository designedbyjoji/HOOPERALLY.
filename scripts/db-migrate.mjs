// Applies db/schema.sql to the database in DATABASE_URL. Idempotent.
// Usage: npm run db:migrate   (reads .env.local / .env.development.local)
import { readFileSync } from 'node:fs'
import { Pool } from '@neondatabase/serverless'

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL
if (!url) {
  console.error('DATABASE_URL is not set. Run `npx vercel env pull .env.development.local` first.')
  process.exit(1)
}

const pool = new Pool({ connectionString: url })
try {
  await pool.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
  const { rows } = await pool.query(
    "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
  )
  console.log('Schema applied. Tables:', rows.map((r) => r.table_name).join(', '))
} finally {
  await pool.end()
}
