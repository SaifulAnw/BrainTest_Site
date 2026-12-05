import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { z } from 'zod'
import { getApiErrorMessage } from '../../lib/api'
import { categoryApi } from '../../lib/category-api'
import { questionApi } from '../../lib/question-api'
import type { Question } from '../../types/question'

const questionSchema = z.object({
  question_text: z.string().trim().min(1, 'Question text is required').max(5000),
  question_type: z.enum(['multiple_choice', 'essay']),
  description: z.string().max(2000).optional().or(z.literal('')),
  image_url: z.string().max(2048).optional().or(z.literal('')),
  category_id: z.string().optional().or(z.literal('')),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  points: z.number({ error: 'Points must be a valid number' }).int({ error: 'Points must be a whole number' }).min(1, 'Points must be at least 1').max(1000, 'Points must be at most 1000'),
  explanation: z.string().max(5000).optional().or(z.literal('')),
  reference_answer: z.string().max(50000).optional().or(z.literal('')),
  rubric: z.string().max(20000).optional().or(z.literal('')),
  is_active: z.boolean(),
  options: z.array(z.object({
    id: z.string().optional(),
    option_text: z.string().trim().min(1, 'Option text is required').max(1000),
    is_correct: z.boolean(),
  })),
}).superRefine((values, context) => {
  if (values.question_type === 'multiple_choice') {
    if (values.options.length < 2 || values.options.length > 20) {
      context.addIssue({ code: 'custom', path: ['options'], message: 'Multiple-choice questions require 2 to 20 options' })
    }
    if (values.options.filter((option) => option.is_correct).length !== 1) {
      context.addIssue({ code: 'custom', path: ['options'], message: 'Exactly one option must be correct' })
    }
    if (new Set(values.options.map((option) => option.option_text.toLowerCase())).size !== values.options.length) {
      context.addIssue({ code: 'custom', path: ['options'], message: 'Option text must be unique' })
    }
  } else if (values.options.length > 0) {
    context.addIssue({ code: 'custom', path: ['options'], message: 'Essay questions cannot have options' })
  }
})

type QuestionFormValues = z.infer<typeof questionSchema>

export function QuestionPage() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [difficultyFilter, setDifficultyFilter] = useState('')
  const [formQuestion, setFormQuestion] = useState<Question | null | undefined>(undefined)
  const [previewQuestion, setPreviewQuestion] = useState<Question | null>(null)
  const [deleteQuestion, setDeleteQuestion] = useState<Question | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const query = useQuery({
    queryKey: ['questions', { page, search, categoryFilter, difficultyFilter }],
    queryFn: () => questionApi.list({
      page,
      per_page: 20,
      search: search || undefined,
      category_id: categoryFilter || undefined,
      difficulty: difficultyFilter ? difficultyFilter as 'easy' | 'medium' | 'hard' : undefined,
    }).then((response) => response.data),
  })

  const categoriesQuery = useQuery({
    queryKey: ['question-form-categories'],
    queryFn: () => categoryApi.list({ page: 1, per_page: 100 }).then((response) => response.data),
  })

  const createMutation = useMutation({
    mutationFn: (values: QuestionFormValues) => questionApi.create({
      ...values,
      points: Number(values.points),
      category_id: values.category_id || null,
      description: values.description || null,
      image_url: values.image_url || null,
      explanation: values.explanation || null,
      reference_answer: values.reference_answer || null,
      rubric: values.rubric || null,
    }),
    onSuccess: async () => {
      setFormQuestion(undefined)
      setFeedback({ type: 'success', message: 'Question created.' })
      await queryClient.invalidateQueries({ queryKey: ['questions'] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error) }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: QuestionFormValues }) => questionApi.update(id, {
      ...values,
      points: Number(values.points),
      category_id: values.category_id || null,
      description: values.description || null,
      image_url: values.image_url || null,
      explanation: values.explanation || null,
      reference_answer: values.reference_answer || null,
      rubric: values.rubric || null,
    }),
    onSuccess: async () => {
      setFormQuestion(undefined)
      setFeedback({ type: 'success', message: 'Question updated.' })
      await queryClient.invalidateQueries({ queryKey: ['questions'] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error) }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => questionApi.delete(id),
    onSuccess: async () => {
      setDeleteQuestion(null)
      setFeedback({ type: 'success', message: 'Question deleted.' })
      await queryClient.invalidateQueries({ queryKey: ['questions'] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error) }),
  })

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  const isMutating = createMutation.isPending || updateMutation.isPending
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.meta.total / query.data.meta.per_page)) : 1

  const categoryName = (categoryId: string | null) => categoriesQuery.data?.data.find((category) => category.id === categoryId)?.name ?? 'Uncategorized'

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-xl font-semibold text-slate-950">Question Bank</h2><p className="mt-1 text-sm text-slate-500">Create multiple-choice and essay questions.</p></div>
        <button type="button" onClick={() => setFormQuestion(null)} className="inline-flex h-10 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"><Plus className="mr-2 h-4 w-4" /> New question</button>
      </div>

      {feedback && <div role="status" className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}><span>{feedback.message}</span><button type="button" aria-label="Dismiss message" onClick={() => setFeedback(null)} className="rounded p-1"><X className="h-4 w-4" /></button></div>}

      <div className="flex flex-col gap-3 lg:flex-row">
        <form onSubmit={submitSearch} className="flex max-w-md flex-1 gap-2">
          <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input aria-label="Search questions" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} className="h-10 w-full rounded-md border border-slate-300 pl-9 pr-3 text-sm" placeholder="Search questions" /></div>
          <button type="submit" className="h-10 rounded-md border border-slate-300 px-3 text-sm">Search</button>
        </form>
        <select aria-label="Category filter" value={categoryFilter} onChange={(event) => { setPage(1); setCategoryFilter(event.target.value) }} className="h-10 rounded-md border border-slate-300 px-3 text-sm"><option value="">All categories</option>{categoriesQuery.data?.data.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
        <select aria-label="Difficulty filter" value={difficultyFilter} onChange={(event) => { setPage(1); setDifficultyFilter(event.target.value) }} className="h-10 rounded-md border border-slate-300 px-3 text-sm"><option value="">All difficulties</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
      </div>

      {query.isLoading ? (
        <div aria-label="Loading questions" className="space-y-2">{[0, 1, 2].map((item) => <div key={item} className="h-20 animate-pulse rounded-lg border border-slate-200 bg-slate-100" />)}</div>
      ) : query.isError ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-white p-6"><p className="font-medium">Unable to load questions</p><p className="mt-1 text-sm text-slate-500">{getApiErrorMessage(query.error)}</p><button type="button" onClick={() => query.refetch()} className="mt-4 inline-flex h-9 items-center rounded-md border border-slate-300 px-3 text-sm"><RefreshCw className="mr-2 h-4 w-4" />Retry</button></div>
      ) : !query.data ? null : query.data.data.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center"><p className="font-medium">No questions found</p><p className="mt-1 text-sm text-slate-500">Create a question or adjust your filters.</p></div>
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left text-sm"><thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Question</th><th className="px-5 py-3">Type</th><th className="px-5 py-3">Category</th><th className="px-5 py-3">Difficulty</th><th className="px-5 py-3">Points</th><th className="px-5 py-3">Options</th><th className="px-5 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{query.data.data.map((question) => (
              <tr key={question.id}><td className="max-w-lg px-5 py-4 font-medium text-slate-900"><span className="line-clamp-2">{question.question_text}</span></td><td className="px-5 py-4 text-slate-600">{question.question_type === 'essay' ? 'Essay' : 'Multiple choice'}</td><td className="px-5 py-4 text-slate-500">{categoryName(question.category_id)}</td><td className="px-5 py-4 capitalize text-slate-600">{question.difficulty}</td><td className="px-5 py-4 text-slate-600">{question.points}</td><td className="px-5 py-4 text-slate-600">{question.options.length}</td><td className="px-5 py-4"><div className="flex justify-end gap-1"><button type="button" aria-label={`Preview ${question.question_text}`} onClick={() => setPreviewQuestion(question)} className="rounded p-2 text-slate-500 hover:bg-slate-100"><Eye className="h-4 w-4" /></button><button type="button" aria-label={`Edit ${question.question_text}`} onClick={() => setFormQuestion(question)} className="rounded p-2 text-slate-500 hover:bg-slate-100"><Pencil className="h-4 w-4" /></button><button type="button" aria-label={`Delete ${question.question_text}`} onClick={() => setDeleteQuestion(question)} className="rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button></div></td></tr>
            ))}</tbody></table>
          </div>
          <div className="flex items-center justify-between text-sm text-slate-600"><span>Page {query.data.meta.page} of {totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="h-9 rounded-md border px-3 disabled:opacity-40">Previous</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)} className="h-9 rounded-md border px-3 disabled:opacity-40">Next</button></div></div>
        </>
      )}

      {formQuestion !== undefined && <QuestionFormDialog question={formQuestion} categories={categoriesQuery.data?.data ?? []} isPending={isMutating} onClose={() => setFormQuestion(undefined)} onSubmit={(values) => formQuestion ? updateMutation.mutate({ id: formQuestion.id, values }) : createMutation.mutate(values)} />}
      {previewQuestion && <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="question-preview-title" className="w-full max-w-xl rounded-xl bg-white p-6"><div className="flex items-start justify-between"><h3 id="question-preview-title" className="text-lg font-semibold">Question preview</h3><button type="button" aria-label="Close preview" onClick={() => setPreviewQuestion(null)} className="rounded p-1.5"><X className="h-4 w-4" /></button></div><p className="mt-5 font-medium">{previewQuestion.question_text}</p>{previewQuestion.question_type === 'essay' ? <textarea aria-label="Essay answer preview" disabled rows={4} className="mt-4 w-full rounded-md border border-slate-200 px-3 py-2 text-sm" placeholder="Free-text answer" /> : <div className="mt-4 space-y-2">{previewQuestion.options.map((option) => <label key={option.id} className="flex items-center rounded-md border border-slate-200 px-3 py-2 text-sm"><input type="radio" name="preview" disabled className="mr-3" />{option.option_text}</label>)}</div>}</div></div>}
      {deleteQuestion && <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="delete-question-title" className="w-full max-w-md rounded-xl bg-white p-6"><h3 id="delete-question-title" className="text-lg font-semibold">Delete question?</h3><p className="mt-2 text-sm text-slate-500">This will remove the question from the question bank. Historical attempt data will remain intact.</p><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setDeleteQuestion(null)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deleteQuestion.id)} className="h-9 rounded-md bg-red-600 px-3 text-sm text-white disabled:opacity-60">{deleteMutation.isPending ? 'Deleting...' : 'Delete question'}</button></div></div></div>}
    </div>
  )
}

function QuestionFormDialog({ question, categories, isPending, onClose, onSubmit }: { question: Question | null; categories: { id: string; name: string }[]; isPending: boolean; onClose: () => void; onSubmit: (values: QuestionFormValues) => void }) {
  const form = useForm<QuestionFormValues, unknown, QuestionFormValues>({ resolver: zodResolver(questionSchema), defaultValues: question ? { question_text: question.question_text, question_type: question.question_type, description: question.description ?? '', image_url: question.image_url ?? '', category_id: question.category_id ?? '', difficulty: question.difficulty, points: question.points, explanation: question.explanation ?? '', reference_answer: question.reference_answer ?? '', rubric: question.rubric ?? '', is_active: question.is_active, options: question.options.map((option) => ({ id: option.id, option_text: option.option_text, is_correct: option.is_correct })) } : { question_text: '', question_type: 'multiple_choice', description: '', image_url: '', category_id: '', difficulty: 'medium', points: 1, explanation: '', reference_answer: '', rubric: '', is_active: true, options: [{ option_text: '', is_correct: true }, { option_text: '', is_correct: false }] } })
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name: 'options' })

  const setCorrect = (index: number) => fields.forEach((_, optionIndex) => form.setValue(`options.${optionIndex}.is_correct`, optionIndex === index, { shouldValidate: true }))
  const questionType = form.watch('question_type')
  const changeQuestionType = (type: 'multiple_choice' | 'essay') => {
    form.setValue('question_type', type)
    if (type === 'essay') {
      replace([])
    } else if (form.getValues('options').length < 2) {
      replace([{ option_text: '', is_correct: true }, { option_text: '', is_correct: false }])
    }
  }

  return <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="question-form-title" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-6"><div className="flex items-center justify-between"><h3 id="question-form-title" className="text-lg font-semibold">{question ? 'Edit question' : 'Create question'}</h3><button type="button" aria-label="Close question form" onClick={onClose} className="rounded p-1.5"><X className="h-4 w-4" /></button></div><form onSubmit={form.handleSubmit(onSubmit)} noValidate className="mt-5 space-y-4">
    <div><label htmlFor="question-text" className="mb-1.5 block text-sm font-medium">Question text</label><textarea id="question-text" rows={3} className="w-full rounded-md border px-3 py-2 text-sm" {...form.register('question_text')} />{form.formState.errors.question_text && <p className="mt-1 text-sm text-red-600">{form.formState.errors.question_text.message}</p>}</div>
    <div><label htmlFor="question-type" className="mb-1.5 block text-sm font-medium">Question type</label><select id="question-type" className="h-10 w-full rounded-md border px-3 text-sm" value={questionType} onChange={(event) => changeQuestionType(event.target.value === 'essay' ? 'essay' : 'multiple_choice')}><option value="multiple_choice">Multiple choice</option><option value="essay">Essay</option></select></div>
    <div className="grid gap-4 sm:grid-cols-3"><div><label htmlFor="question-category" className="mb-1.5 block text-sm font-medium">Category</label><select id="question-category" className="h-10 w-full rounded-md border px-3 text-sm" {...form.register('category_id')}><option value="">Uncategorized</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div><div><label htmlFor="question-difficulty" className="mb-1.5 block text-sm font-medium">Difficulty</label><select id="question-difficulty" className="h-10 w-full rounded-md border px-3 text-sm" {...form.register('difficulty')}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></div><div><label htmlFor="question-points" className="mb-1.5 block text-sm font-medium">Points</label><input id="question-points" type="number" min={1} max={1000} className="h-10 w-full rounded-md border px-3 text-sm" {...form.register('points', { setValueAs: (value) => typeof value === 'string' && value.trim() === '' ? undefined : Number(value) })} />{form.formState.errors.points && <p className="mt-1 text-sm text-red-600">{form.formState.errors.points.message}</p>}</div></div>
    <div><label htmlFor="question-explanation" className="mb-1.5 block text-sm font-medium">Explanation</label><textarea id="question-explanation" rows={3} className="w-full rounded-md border px-3 py-2 text-sm" {...form.register('explanation')} /></div>
    {questionType === 'essay' ? <>
      <div><label htmlFor="question-reference-answer" className="mb-1.5 block text-sm font-medium">Reference answer (Admin only)</label><textarea id="question-reference-answer" rows={3} className="w-full rounded-md border px-3 py-2 text-sm" {...form.register('reference_answer')} /></div>
      <div><label htmlFor="question-rubric" className="mb-1.5 block text-sm font-medium">Grading rubric (Admin only)</label><textarea id="question-rubric" rows={3} className="w-full rounded-md border px-3 py-2 text-sm" {...form.register('rubric')} /></div>
    </> : <div><div className="mb-2 flex items-center justify-between"><p className="text-sm font-medium">Options</p><button type="button" onClick={() => append({ option_text: '', is_correct: false })} className="rounded-md border px-3 py-1.5 text-sm"><Plus className="mr-1 inline h-4 w-4" />Add option</button></div><div className="space-y-2">{fields.map((field, index) => <div key={field.id} className="flex items-center gap-2"><input type="radio" aria-label={`Correct answer ${index + 1}`} checked={form.watch(`options.${index}.is_correct`)} onChange={() => setCorrect(index)} /><input aria-label={`Option ${index + 1}`} className="h-10 flex-1 rounded-md border px-3 text-sm" {...form.register(`options.${index}.option_text`)} /><button type="button" aria-label={`Remove option ${index + 1}`} disabled={fields.length <= 2} onClick={() => remove(index)} className="rounded p-2 text-slate-500 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button></div>)}</div>{form.formState.errors.options && <p className="mt-2 text-sm text-red-600">{typeof form.formState.errors.options.message === 'string' ? form.formState.errors.options.message : 'Check the options'}</p>}</div>}
    <div className="flex justify-end gap-3 pt-2"><button type="button" onClick={onClose} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="submit" disabled={isPending} className="h-9 rounded-md bg-slate-900 px-3 text-sm text-white disabled:opacity-60">{isPending ? 'Saving...' : question ? 'Save changes' : 'Create question'}</button></div>
  </form></div></div>
}
