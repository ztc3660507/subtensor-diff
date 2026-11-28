import type { Network } from '../core/model.ts'

export const ENDPOINTS: Record<Network, readonly string[]> = {
  finney: ['wss://entrypoint-finney.opentensor.ai:443', 'wss://archive.chain.opentensor.ai:443'],
  testnet: ['wss://test.finney.opentensor.ai:443'],
}

export const GENESIS: Record<Network, string> = {
  finney: '0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03',
  testnet: '0x8f9cf856bf558a14440e75569c9e58594757048d7b3a84b5d25f6bd978263105',
}

const readMethods = ['chain_getFinalizedHead', 'chain_getHeader', 'chain_getBlockHash',
  'state_getRuntimeVersion', 'state_getStorage', 'state_queryStorageAt', 'state_call'] as const
type ReadMethod = typeof readMethods[number]


const stateCalls = new Set(['Metadata_metadata_at_version', 'SubnetInfoRuntimeApi_get_metagraph'])

interface Response {
  id?: number
  result?: unknown
  error?: { message: string }
}

export class ChainError extends Error {
  status: number

  constructor(message: string, status = 502) {
    super(message)
    this.name = 'ChainError'
    this.status = status
  }
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class ReadRpc {
  readonly endpoint: string
  private socket: WebSocket
  private opened: Promise<void>
  private pending = new Map<number, Pending>()
  private id = 0

  constructor(endpoint: string) {
    this.endpoint = endpoint
    this.socket = new WebSocket(endpoint)
    this.opened = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.socket.close()
        reject(new ChainError('Connection timed out.', 504))
      }, 8_000)
      const fail = () => {
        clearTimeout(timer)
        reject(new ChainError('WebSocket connection failed.'))
      }
      this.socket.addEventListener('open', () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
      this.socket.addEventListener('error', fail, { once: true })
      this.socket.addEventListener('close', fail, { once: true })
    })
    this.socket.addEventListener('message', event => {
      if (typeof event.data !== 'string') return
      let result: Response
      try {
        result = JSON.parse(event.data) as Response
      } catch {
        return
      }
      if (result.id === undefined) return
      const request = this.pending.get(result.id)
      if (!request) return
      clearTimeout(request.timer)
      this.pending.delete(result.id)
      if (result.error) request.reject(new ChainError(result.error.message))
      else request.resolve(result.result)
    })
    this.socket.addEventListener('close', () => {
      for (const request of this.pending.values()) {
        clearTimeout(request.timer)
        request.reject(new ChainError('RPC connection closed before the response arrived.'))
      }
      this.pending.clear()
    })
  }

  async call<T>(method: ReadMethod, params: unknown[] = []): Promise<T> {
    if (!readMethods.includes(method)) throw new ChainError('RPC method is outside the read-only allowlist.', 400)
    if (method === 'state_call' && !stateCalls.has(String(params[0]))) {
      throw new ChainError('Runtime call is outside the read-only allowlist.', 400)
    }
    await this.opened
    if (this.socket.readyState !== WebSocket.OPEN) throw new ChainError('RPC connection closed.')
    return new Promise<T>((resolve, reject) => {
      const id = ++this.id
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new ChainError(method + (method === 'state_call' ? '/' + String(params[0]) : '') + ' timed out.', 504))
      }, params[0] === 'Metadata_metadata_at_version' ? 100_000 : method === 'state_call' ? 35_000 : 25_000)
      this.pending.set(id, { resolve: value => resolve(value as T), reject, timer })
      try {
        this.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  close() {
    this.socket.close()
  }
}
