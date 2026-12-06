import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Eye, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { getApiErrorMessage } from '../../lib/api'
import { assessmentApi } from '../../lib/assessment-api'
import { questionApi } from '../../lib/question-api'
import type { Assessment } from '../../types/assessment'

export function AssessmentQuestionAssignment({ assessment }: { assessment: Assessment }) {
  const assessmentId = assessment.id
  const status = assessment.status
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard' | ''>('')
  const [removeQuestionId, setRemoveQuestionId] = useState<string | null>(null)
  const [removeQuestionText, setRemoveQuestionText] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const assignmentsQuery = useQuery({
    queryKey: ['assessment-questions', assessmentId],
    queryFn: () => assessmentApi.listQuestions(assessmentId).then((response) => response.data),
  })

  const availableQuery = useQuery({
    queryKey: ['assessment-available-questions', assessmentId, { search, difficulty }],
    queryFn: () => questionApi.list({
      page: 1,
      per_page: 100,
      search: search || undefined,
      difficulty: difficulty || undefined,
    }).then((response) => response.data),
  })

  const invalidateAssignments = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['assessment-questions', assessmentId] }),
      queryClient.invalidateQueries({ queryKey: ['assessment-available-questions', assessmentId] }),
    ])
  }

  const addMutation = useMutation({
    mutationFn: (questionId: string) => assessmentApi.addQuestion(assessmentId, questionId),
    onSuccess: async () => {
      setFeedback({ type: 'success', message: 'Question assigned.' })
      await invalidateAssignments()
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to assign the question.') }),
  })

  const reorderMutation = useMutation({
    mutationFn: (questionIds: string[]) => assessmentApi.reorderQuestions(assessmentId, questionIds),
    onSuccess: async () => {
      setFeedback({ type: 'success', message: 'Question order saved.' })
      await invalidateAssignments()
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to save question order.') }),
  })

  const removeMutation = useMutation({
    mutationFn: (questionId: string) => assessmentApi.removeQuestion(assessmentId, questionId),
    onSuccess: async () => {
      setRemoveQuestionId(null)
      setRemoveQuestionText('')
      setFeedback({ type: 'success', message: 'Question removed.' })
      await invalidateAssignments()
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to remove the question.') }),
  })

  const assigned = [...(assignmentsQuery.data?.data ?? [])].sort(
    (left, right) => left.display_order - right.display_order,
  )
  const assignedIds = new Set(assigned.map((item) => item.question.id))
  const available = (availableQuery.data?.data ?? []).filter((question) => !assignedIds.has(question.id))
  const mutable = status === 'draft'
  const mutationPending = addMutation.isPending || removeMutation.isPending || reorderMutation.isPending
  const totalPoints = assigned.reduce((total, item) => total + item.question.points, 0)
  const difficultyCounts = assigned.reduce(
    (counts, item) => {
      counts[item.question.difficulty] += 1
      return counts
    },
    { easy: 0, medium: 0, hard: 0 },
  )

  const moveQuestion = (index: number, direction: -1 | 1) => {
    const destination = index + direction
    if (destination < 0 || destination >= assigned.length) return
    const orderedIds = assigned.map((item) => item.question.id)
    ;[orderedIds[index], orderedIds[destination]] = [orderedIds[destination], orderedIds[index]]
    reorderMutation.mutate(orderedIds)
  }

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault()
    setSearch(searchInput.trim())
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-semibold text-slate-950">Assessment builder</h3>
        <button type="button" disabled={assigned.length === 0} onClick={() => setPreviewOpen(true)} className="inline-flex h-9 items-center rounded-md border px-3 text-sm disabled:opacity-40"><Eye className="mr-2 h-4 w-4" />Preview</button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-slate-200 px-3 py-3"><p className="text-xs uppercase tracking-wide text-slate-400">Questions</p><p className="mt-1 text-lg font-semibold text-slate-900">{assigned.length}</p></div>
        <div className="rounded-md border border-slate-200 px-3 py-3"><p className="text-xs uppercase tracking-wide text-slate-400">Total points</p><p className="mt-1 text-lg font-semibold text-slate-900">{totalPoints}</p></div>
        <div className="rounded-md border border-slate-200 px-3 py-3"><p className="text-xs uppercase tracking-wide text-slate-400">Difficulty</p><p className="mt-1 text-sm text-slate-700">Easy {difficultyCounts.easy} · Medium {difficultyCounts.medium} · Hard {difficultyCounts.hard}</p></div>
        <div className={`rounded-md border px-3 py-3 ${assignmentsQuery.data?.ready ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}><p className="text-xs uppercase tracking-wide text-slate-400">Publish readiness</p><p className="mt-1 text-sm font-semibold">{assignmentsQuery.data?.ready ? 'Ready' : 'Needs attention'}</p></div>
      </div>

      {assignmentsQuery.data?.issues && assignmentsQuery.data.issues.length > 0 && (
        <div role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          <ul className="list-disc space-y-1 pl-5">{assignmentsQuery.data.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
        </div>
      )}

      {!mutable && (
        <div role="status" className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          Question assignments are read-only because this assessment is {status}.
        </div>
      )}

      {feedback && (
        <div role="status" className={`mt-4 flex items-center justify-between rounded-md border px-3 py-2.5 text-sm ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
          <span>{feedback.message}</span>
          <button type="button" aria-label="Dismiss assignment message" onClick={() => setFeedback(null)} className="rounded p-1"><X className="h-4 w-4" /></button>
        </div>
      )}

      {assignmentsQuery.isLoading ? (
        <div aria-label="Loading assigned questions" className="mt-4 space-y-2">{[0, 1].map((item) => <div key={item} className="h-16 animate-pulse rounded border bg-slate-100" />)}</div>
      ) : assignmentsQuery.isError ? (
        <div role="alert" className="mt-4 rounded border border-red-200 bg-red-50 p-4 text-sm"><p className="font-medium">Unable to load assigned questions</p><p className="mt-1 text-slate-600">{getApiErrorMessage(assignmentsQuery.error)}</p><button type="button" onClick={() => assignmentsQuery.refetch()} className="mt-3 h-8 rounded border px-3"><RefreshCw className="mr-1 inline h-3 w-3" />Retry</button></div>
      ) : assigned.length === 0 ? (
        <div className="mt-4 rounded-md border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">No questions are assigned yet.</div>
      ) : (
        <div className="mt-4 divide-y rounded-md border border-slate-200">
          {assigned.map((item) => (
            <div key={item.question.id} className="flex items-start gap-3 px-4 py-3">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-medium">{item.display_order + 1}</span>
              <div className="min-w-0 flex-1"><p className="text-sm font-medium text-slate-900">{item.question.question_text}</p><p className="mt-1 text-xs capitalize text-slate-500">{item.question.difficulty} · {item.question.points} points</p></div>
              {mutable && (
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={`Move ${item.question.question_text} up`} disabled={mutationPending || assigned.findIndex((entry) => entry.question.id === item.question.id) === 0} onClick={() => moveQuestion(assigned.findIndex((entry) => entry.question.id === item.question.id), -1)} className="rounded p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronUp className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Move ${item.question.question_text} down`} disabled={mutationPending || assigned.findIndex((entry) => entry.question.id === item.question.id) === assigned.length - 1} onClick={() => moveQuestion(assigned.findIndex((entry) => entry.question.id === item.question.id), 1)} className="rounded p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronDown className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Remove ${item.question.question_text}`} disabled={mutationPending} onClick={() => { setRemoveQuestionId(item.question.id); setRemoveQuestionText(item.question.question_text) }} className="rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {mutable && (
        <div className="mt-6 border-t pt-5">
          <h4 className="text-sm font-semibold text-slate-950">Available questions</h4>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <form onSubmit={submitSearch} className="flex flex-1 gap-2">
              <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input aria-label="Search available questions" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} className="h-9 w-full rounded-md border border-slate-300 pl-9 pr-3 text-sm" placeholder="Search questions" /></div>
              <button type="submit" className="h-9 rounded-md border px-3 text-sm">Search</button>
            </form>
            <select aria-label="Available question difficulty" value={difficulty} onChange={(event) => setDifficulty(event.target.value as '' | 'easy' | 'medium' | 'hard')} className="h-9 rounded-md border px-3 text-sm"><option value="">All difficulties</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
          </div>

          {availableQuery.isLoading ? (
            <div aria-label="Loading available questions" className="mt-3 space-y-2">{[0, 1].map((item) => <div key={item} className="h-16 animate-pulse rounded border bg-slate-100" />)}</div>
          ) : availableQuery.isError ? (
            <div role="alert" className="mt-3 rounded border border-red-200 bg-red-50 p-4 text-sm"><p>Unable to load available questions</p><p className="mt-1 text-slate-600">{getApiErrorMessage(availableQuery.error)}</p><button type="button" onClick={() => availableQuery.refetch()} className="mt-3 h-8 rounded border px-3"><RefreshCw className="mr-1 inline h-3 w-3" />Retry</button></div>
          ) : available.length === 0 ? (
            <div className="mt-3 rounded-md border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">No available questions found.</div>
          ) : (
            <div className="mt-3 divide-y rounded-md border border-slate-200">
              {available.map((question) => (
                <div key={question.id} className="flex items-start gap-3 px-4 py-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium text-slate-900">{question.question_text}</p><p className="mt-1 text-xs capitalize text-slate-500">{question.difficulty} · {question.points} points</p></div><button type="button" aria-label={`Add ${question.question_text}`} disabled={mutationPending} onClick={() => addMutation.mutate(question.id)} className="inline-flex h-8 items-center rounded-md border px-2.5 text-xs font-medium disabled:opacity-50"><Plus className="mr-1 h-3 w-3" />Add</button></div>
              ))}
            </div>
          )}
        </div>
      )}

      {previewOpen && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="assessment-preview-title" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-6">
            <div className="flex items-start justify-between gap-4">
              <div><h3 id="assessment-preview-title" className="text-lg font-semibold text-slate-950">Assessment preview</h3><p className="mt-1 text-sm text-slate-500">{assessment.title} · {assigned.length} questions · {totalPoints} points</p></div>
              <button type="button" aria-label="Close assessment preview" onClick={() => setPreviewOpen(false)} className="rounded p-1.5"><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border px-3 py-2 text-sm"><span className="text-slate-500">Duration:</span> <span className="font-medium">{assessment.duration_seconds ? `${Math.floor(assessment.duration_seconds / 60)} min` : 'Not set'}</span></div>
              <div className="rounded-md border px-3 py-2 text-sm"><span className="text-slate-500">Passing Grade (%):</span> <span className="font-medium">{assessment.passing_score}%</span></div>
              <div className="rounded-md border px-3 py-2 text-sm"><span className="text-slate-500">Difficulty:</span> <span className="font-medium">Easy {difficultyCounts.easy}, Medium {difficultyCounts.medium}, Hard {difficultyCounts.hard}</span></div>
            </div>
            <div className="mt-5 space-y-4">
              {assigned.map((item, index) => (
                <section key={item.question.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-start gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-medium">{index + 1}</span><div className="min-w-0 flex-1"><p className="font-medium text-slate-900">{item.question.question_text}</p><p className="mt-1 text-xs capitalize text-slate-500">{item.question.difficulty} · {item.question.points} points</p><div className="mt-3 space-y-2">{item.question.options.map((option) => <label key={option.id} className="flex items-center rounded-md border border-slate-200 px-3 py-2 text-sm"><input type="radio" disabled className="mr-3" />{option.option_text}</label>)}</div></div></div>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}

      {removeQuestionId && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="remove-assignment-title" className="w-full max-w-md rounded-lg bg-white p-6">
            <h3 id="remove-assignment-title" className="text-lg font-semibold">Remove question?</h3>
            <p className="mt-2 text-sm text-slate-500">“{removeQuestionText}” will be removed from this assessment. The Question Bank record will remain intact.</p>
            <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={removeMutation.isPending} onClick={() => setRemoveQuestionId(null)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={removeMutation.isPending} onClick={() => removeMutation.mutate(removeQuestionId)} className="h-9 rounded-md bg-red-600 px-3 text-sm text-white disabled:opacity-60">{removeMutation.isPending ? 'Removing...' : 'Remove question'}</button></div>
          </div>
        </div>
      )}
    </section>
  )
}
