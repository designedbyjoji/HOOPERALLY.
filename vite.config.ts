import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, loadEnv } from 'vite'
import type { Plugin, ViteDevServer } from 'vite'

type Handler = (request: Request) => Response | Promise<Response>

/**
 * Serves api/**.ts in `npm run dev` the way Vercel does in production
 * (files export GET / POST / … taking a Web Request and returning a Response).
 */
function apiRoutes(): Plugin {
  return {
    name: 'dev-api-routes',
    configureServer(server: ViteDevServer) {
      // Mounted at /api, so req.url here is the rest of the path (e.g. /auth/google).
      server.middlewares.use('/api', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
        const route = url.pathname.replace(/\/+$/, '')
        const file = resolve(server.config.root, 'api' + route + '.ts')
        if (!route || route.split('/').some((p) => p.startsWith('_') || p === '..') || !existsSync(file)) return next()

        try {
          const mod = (await server.ssrLoadModule(file)) as Record<string, Handler | undefined>
          const handler = mod[req.method ?? 'GET']
          if (!handler) {
            res.statusCode = 405
            return res.end()
          }
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const headers = new Headers()
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
          const request = new Request(new URL('/api' + url.pathname + url.search, url), {
            method: req.method,
            headers,
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          })
          const response = await handler(request)
          res.statusCode = response.status
          response.headers.forEach((v, k) => {
            if (k !== 'set-cookie') res.setHeader(k, v)
          })
          const cookies = response.headers.getSetCookie()
          if (cookies.length) res.setHeader('set-cookie', cookies)
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (e) {
          server.ssrFixStacktrace(e as Error)
          console.error(e)
          res.statusCode = 500
          res.end('API error')
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Make .env / .env.local visible to the API handlers in dev (Vercel injects them in production).
  Object.assign(process.env, { ...loadEnv(mode, process.cwd(), ''), ...process.env })
  return {
    plugins: [react(), apiRoutes()],
  }
})
