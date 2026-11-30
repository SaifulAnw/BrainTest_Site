export interface Category {
  id: string
  name: string
  description: string | null
  created_at: string
}

export interface CategoryListResponse {
  data: Category[]
  meta: {
    page: number
    per_page: number
    total: number
  }
}

export interface CategoryCreateRequest {
  name: string
  description?: string | null
}

export type CategoryUpdateRequest = CategoryCreateRequest
