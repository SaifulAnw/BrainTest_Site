export type QuestionDifficulty = 'easy' | 'medium' | 'hard'
export type QuestionType = 'multiple_choice' | 'essay'

export interface QuestionOption {
  id: string
  question_id: string
  option_text: string
  is_correct: boolean
  display_order: number
}

export interface Question {
  id: string
  question_text: string
  question_type: QuestionType
  description: string | null
  image_url: string | null
  category_id: string | null
  difficulty: QuestionDifficulty
  points: number
  explanation: string | null
  reference_answer: string | null
  rubric: string | null
  is_active: boolean
  is_deleted: boolean
  created_at: string
  updated_at: string
  options: QuestionOption[]
}

export interface QuestionListResponse {
  data: Question[]
  meta: { page: number; per_page: number; total: number }
}

export interface QuestionOptionInput {
  id?: string
  option_text: string
  is_correct: boolean
}

export interface QuestionWriteInput {
  question_text: string
  question_type: QuestionType
  description?: string | null
  image_url?: string | null
  category_id?: string | null
  difficulty: QuestionDifficulty
  points: number
  explanation?: string | null
  reference_answer?: string | null
  rubric?: string | null
  is_active?: boolean
  options: QuestionOptionInput[]
}
