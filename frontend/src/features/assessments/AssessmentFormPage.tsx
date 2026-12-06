import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { getApiErrorMessage } from '../../lib/api'
import { assessmentApi } from '../../lib/assessment-api'
import type { AssessmentWriteInput } from '../../types/assessment'

const assessmentSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(255, 'Title must be 255 characters or fewer'),
  description: z.string().optional().or(z.literal('')),
  instructions: z.string().optional().or(z.literal('')),
  duration_seconds: z.number({ error: 'Duration must be a valid number' }).int('Duration must be a whole number').min(0, 'Duration cannot be negative'),
  passing_score: z.number({ error: 'Passing grade must be a valid number' }).int('Passing grade must be a whole number').min(0, 'Passing grade cannot be negative').max(100, 'Passing grade cannot exceed 100%'),
  max_attempts: z.number({ error: 'Maximum attempts must be a valid number' }).int('Maximum attempts must be a whole number').min(1, 'Maximum attempts must be at least 1').max(10, 'Maximum attempts cannot exceed 10'),
  randomize_questions: z.boolean(),
  question_count: z.number().int('Question count must be a whole number').min(1, 'Question count must be at least 1').nullable(),
  require_fullscreen: z.boolean(),
  disable_copy_paste: z.boolean(),
  max_violations: z.number({ error: 'Maximum violations must be a valid number' }).int('Maximum violations must be a whole number').min(1, 'Maximum violations must be at least 1').max(100, 'Maximum violations cannot exceed 100'),
  violation_action: z.enum(['warn', 'flag', 'terminate']),
  show_results_to_participant: z.boolean(),
  require_email: z.boolean(),
  require_participant_id: z.boolean(),
  available_from: z.string().optional().or(z.literal('')),
  available_until: z.string().optional().or(z.literal('')),
}).superRefine((values, ctx) => {
  if (values.available_from && values.available_until) {
    if (new Date(values.available_from).getTime() >= new Date(values.available_until).getTime()) {
      ctx.addIssue({ code: 'custom', path: ['available_until'], message: 'Available until must be later than available from' })
    }
  }
})

type AssessmentFormValues = z.infer<typeof assessmentSchema>

const numberValue = (value: unknown, nullable = false) => {
  if (value === null || (typeof value === 'string' && value.trim() === '')) return nullable ? null : undefined
  return Number(value)
}

export const toDateTimeInput = (value: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return localDate.toISOString().slice(0, 16)
}

export function AssessmentFormPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const existingQuery = useQuery({
    queryKey: ['assessment', id],
    queryFn: () => assessmentApi.get(id!).then((response) => response.data),
    enabled: Boolean(id),
  })

  const form = useForm<AssessmentFormValues, unknown, AssessmentFormValues>({
    resolver: zodResolver(assessmentSchema),
    defaultValues: {
      title: '', description: '', instructions: '', duration_seconds: 0, passing_score: 0,
      max_attempts: 1, randomize_questions: false, question_count: null, require_fullscreen: false,
      disable_copy_paste: false, max_violations: 5, violation_action: 'warn', show_results_to_participant: true,
      require_email: false, require_participant_id: false, available_from: '', available_until: '',
    },
  })

  const assessment = existingQuery.data

  useEffect(() => {
    if (!assessment) return
    form.reset({
      title: assessment.title,
      description: assessment.description ?? '',
      instructions: assessment.instructions ?? '',
      duration_seconds: assessment.duration_seconds,
      passing_score: assessment.passing_score,
      max_attempts: assessment.max_attempts,
      randomize_questions: assessment.randomize_questions,
      question_count: assessment.question_count,
      require_fullscreen: assessment.require_fullscreen,
      disable_copy_paste: assessment.disable_copy_paste,
      max_violations: assessment.max_violations,
      violation_action: assessment.violation_action,
      show_results_to_participant: assessment.show_results_to_participant,
      require_email: assessment.require_email,
      require_participant_id: assessment.require_participant_id,
      available_from: toDateTimeInput(assessment.available_from),
      available_until: toDateTimeInput(assessment.available_until),
    })
  }, [assessment, form])

  const saveMutation = useMutation({
    mutationFn: (values: AssessmentFormValues) => {
      const payload: AssessmentWriteInput = {
        ...values,
        description: values.description || null,
        instructions: values.instructions || null,
        available_from: values.available_from ? new Date(values.available_from).toISOString() : null,
        available_until: values.available_until ? new Date(values.available_until).toISOString() : null,
      }
      return id ? assessmentApi.update(id, payload) : assessmentApi.create(payload)
    },
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: ['assessments'] })
      await queryClient.invalidateQueries({ queryKey: ['assessment', response.data.id] })
      navigate(`/admin/assessments/${response.data.id}`)
    },
  })

  if (id && existingQuery.isLoading) return <div aria-label="Loading assessment form" className="h-40 animate-pulse rounded-lg border border-slate-200 bg-slate-100" />
  if (id && existingQuery.isError) return <div role="alert" className="rounded-lg border border-red-200 bg-white p-6"><p className="font-medium">Unable to load assessment</p><p className="mt-1 text-sm text-slate-500">{getApiErrorMessage(existingQuery.error)}</p></div>

  const archived = Boolean(assessment && assessment.status === 'archived')

  const onSubmit = (values: AssessmentFormValues) => saveMutation.mutate(values)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <button type="button" onClick={() => navigate(id ? `/admin/assessments/${id}` : '/admin/assessments')} className="mb-3 inline-flex items-center text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="mr-1 h-4 w-4" />Back</button>
        <h2 className="text-xl font-semibold text-slate-950">{id ? 'Edit assessment' : 'New assessment'}</h2>
      </div>

      {archived && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Archived assessments cannot be edited.</div>}

      {saveMutation.isError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{getApiErrorMessage(saveMutation.error)}</div>}

      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
        <fieldset disabled={archived || saveMutation.isPending} className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-5"><h3 className="font-semibold">Basic details</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><label htmlFor="assessment-title" className="mb-1.5 block text-sm font-medium">Title</label><input id="assessment-title" className="h-10 w-full rounded-md border px-3 text-sm" {...form.register('title')} />{form.formState.errors.title && <p className="mt-1 text-sm text-red-600">{form.formState.errors.title.message}</p>}</div>
              <div><label htmlFor="assessment-description" className="mb-1.5 block text-sm font-medium">Description</label><textarea id="assessment-description" rows={3} className="w-full rounded-md border px-3 py-2 text-sm" {...form.register('description')} /></div>
              <div><label htmlFor="assessment-instructions" className="mb-1.5 block text-sm font-medium">Instructions</label><textarea id="assessment-instructions" rows={3} className="w-full rounded-md border px-3 py-2 text-sm" {...form.register('instructions')} /></div>
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5"><h3 className="font-semibold">Scoring and limits</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <NumberField form={form} name="duration_seconds" label="Duration (seconds)" min={0} />
              <NumberField form={form} name="passing_score" label="Passing Grade (%)" min={0} max={100} suffix="%" />
              <NumberField form={form} name="max_attempts" label="Maximum attempts" min={1} max={10} />
              <NumberField form={form} name="question_count" label="Question limit" min={1} nullable />
              <NumberField form={form} name="max_violations" label="Maximum violations" min={1} max={100} />
              <div><label htmlFor="violation-action" className="mb-1.5 block text-sm font-medium">Violation action</label><select id="violation-action" className="h-10 w-full rounded-md border px-3 text-sm" {...form.register('violation_action')}><option value="warn">Warn</option><option value="flag">Flag</option><option value="terminate">Terminate</option></select></div>
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5"><h3 className="font-semibold">Availability and behavior</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="available-from" className="mb-1.5 block text-sm font-medium">Available from</label><input id="available-from" type="datetime-local" className="h-10 w-full rounded-md border px-3 text-sm" {...form.register('available_from')} />{form.formState.errors.available_from && <p className="mt-1 text-sm text-red-600">{form.formState.errors.available_from.message}</p>}</div>
              <div><label htmlFor="available-until" className="mb-1.5 block text-sm font-medium">Available until</label><input id="available-until" type="datetime-local" className="h-10 w-full rounded-md border px-3 text-sm" {...form.register('available_until')} />{form.formState.errors.available_until && <p className="mt-1 text-sm text-red-600">{form.formState.errors.available_until.message}</p>}</div>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <CheckboxField form={form} name="randomize_questions" label="Randomize questions" />
              <CheckboxField form={form} name="require_fullscreen" label="Require fullscreen" />
              <CheckboxField form={form} name="disable_copy_paste" label="Disable copy/paste" />
              <CheckboxField form={form} name="show_results_to_participant" label="Show results to participant" />
              <CheckboxField form={form} name="require_email" label="Require email" />
              <CheckboxField form={form} name="require_participant_id" label="Require participant ID" />
            </div>
          </section>

          <div className="flex justify-end gap-3"><button type="button" onClick={() => navigate(id ? `/admin/assessments/${id}` : '/admin/assessments')} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="submit" disabled={archived || saveMutation.isPending} className="h-9 rounded-md bg-slate-900 px-3 text-sm font-medium text-white disabled:opacity-60">{saveMutation.isPending ? 'Saving...' : id ? 'Save changes' : 'Create assessment'}</button></div>
        </fieldset>
      </form>
    </div>
  )
}

function NumberField({ form, name, label, min, max, nullable = false, suffix }: { form: ReturnType<typeof useForm<AssessmentFormValues, unknown, AssessmentFormValues>>; name: 'duration_seconds' | 'passing_score' | 'max_attempts' | 'question_count' | 'max_violations'; label: string; min?: number; max?: number; nullable?: boolean; suffix?: string }) {
  const error = form.formState.errors[name]
  return <div><label htmlFor={name} className="mb-1.5 block text-sm font-medium">{label}</label><div className="relative"><input id={name} type="number" min={min} max={max} className={`h-10 w-full rounded-md border px-3 text-sm ${suffix ? 'pr-8' : ''}`} {...form.register(name, { setValueAs: (value) => numberValue(value, nullable) })} />{suffix && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-500">{suffix}</span>}</div>{error && <p className="mt-1 text-sm text-red-600">{typeof error.message === 'string' ? error.message : 'Enter a valid number'}</p>}</div>
}

function CheckboxField({ form, name, label }: { form: ReturnType<typeof useForm<AssessmentFormValues, unknown, AssessmentFormValues>>; name: 'randomize_questions' | 'require_fullscreen' | 'disable_copy_paste' | 'show_results_to_participant' | 'require_email' | 'require_participant_id'; label: string }) {
  return <label className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"><input type="checkbox" {...form.register(name)} />{label}</label>
}
