interface SavedAddress {
  host: string
  serial?: string
}

const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'ENOTFOUND'])
const AUTH_RE = /not\s?authorized|unauthorized|forbidden|\b40[13]\b|password|locked/i

function readableError(error: unknown, host: string): Error {
  const { code, message } = error as NodeJS.ErrnoException
  if (UNREACHABLE_CODES.has(code ?? '') || message === 'Network timeout') {
    return new Error(`Câmera não encontrada em ${host}`, { cause: error })
  }
  if (AUTH_RE.test(message)) return new Error('Usuário ou senha recusados pela câmera', { cause: error })
  return error as Error
}

// Procura pelo número de série antes de conectar porque o DHCP pode ter dado o IP salvo a outra câmera.
// Sem número de série não tenta outro IP: a senha iria para um aparelho desconhecido.
export async function connectWithRecovery<T>(
  saved: SavedAddress,
  connect: (host: string) => Promise<T>,
  locate: (serial: string) => Promise<string | null>,
): Promise<T> {
  const located = saved.serial ? await locate(saved.serial) : null
  const host = located ?? saved.host
  try {
    return await connect(host)
  } catch (error) {
    throw readableError(error, host)
  }
}
