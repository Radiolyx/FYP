const API_BASE_URL =
  import.meta.env.VITE_API_URL ??
  (import.meta.env.DEV ? '' : 'https://fyp-backend-tawny.vercel.app')

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers)
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  })
  const body = await response.text()

  if (!response.ok) {
    let message = body
    try {
      const errorBody: unknown = JSON.parse(body)
      if (
        typeof errorBody === 'object' &&
        errorBody !== null &&
        'message' in errorBody
      ) {
        const apiMessage = errorBody.message
        message = Array.isArray(apiMessage)
          ? apiMessage.join(', ')
          : String(apiMessage)
      }
    } catch {
      message = body || response.statusText
    }
    throw new ApiError(
      message || `Request failed with status ${response.status}`,
      response.status,
    )
  }

  return body ? (JSON.parse(body) as T) : (undefined as T)
}
