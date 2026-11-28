import { fileURLToPath } from 'node:url'
import fastifyStatic from '@fastify/static'
import { buildApp } from './app.ts'
import { integer } from '../core/options.ts'
import { message } from '../subtensor/adapter.ts'

async function main() {
  const dev = process.argv.includes('--dev')
  const host = '127.0.0.1'
  const port = integer(process.env.PORT ?? '4173', 'PORT', 65_535)
  const app = buildApp()
  if (!dev) {
    await app.register(fastifyStatic, { root: fileURLToPath(new URL('../../web/', import.meta.url)) })
  }
  const api = await app.listen({ host, port: dev ? 0 : port })
  if (dev) {
    try {
      const { createServer } = await import('vite')
      const vite = await createServer({ server: { host, port, strictPort: true, proxy: { '/api': api } } })
      await vite.listen()
      console.log('SubtensorDiff workbench   http://' + host + ':' + port)
      process.once('SIGINT', () => void Promise.all([vite.close(), app.close()]))
    } catch (error) {
      await app.close()
      throw error
    }
  } else {
    console.log('SubtensorDiff workbench   ' + api)
    process.once('SIGINT', () => void app.close())
  }
}

main().catch(error => {
  console.error('SubtensorDiff:', message(error))
  process.exitCode = 1
})
