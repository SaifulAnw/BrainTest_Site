export interface ApiError {
  error: {
    code: string
    message: string
    details: unknown[]
  }
}

export interface ApiResponse<T> {
  data: T
  meta?: {
    page: number
    per_page: number
    total: number
  }
}

export interface HealthStatus {
  status: string
  service?: string
  database?: string
}
