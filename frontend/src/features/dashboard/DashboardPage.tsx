import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck, FileEdit, PackageCheck, RefreshCw } from 'lucide-react'
import { assessmentApi } from '../../lib/assessment-api'
import { getApiErrorMessage } from '../../lib/api'
import type { AssessmentStatus } from '../../types/assessment'

async function fetchDashboardData() {
  const [draft, published, archived, recent] = await Promise.all([
    assessmentApi.list({ page: 1, per_page: 1, status: 'draft' }),
    assessmentApi.list({ page: 1, per_page: 1, status: 'published' }),
    assessmentApi.list({ page: 1, per_page: 1, status: 'archived' }),
    assessmentApi.list({ page: 1, per_page: 5 }),
  ])

  return {
    draft: draft.data.meta?.total ?? draft.data.data.length,
    published: published.data.meta?.total ?? published.data.data.length,
    archived: archived.data.meta?.total ?? archived.data.data.length,
    recent: recent.data.data,
  }
}

const statusStyles: Record<AssessmentStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  published: 'bg-emerald-50 text-emerald-700',
  archived: 'bg-amber-50 text-amber-700',
}

export function DashboardPage() {
  const query = useQuery({
    queryKey: ['dashboard', 'assessments'],
    queryFn: fetchDashboardData,
  })

  if (query.isLoading) {
    return (
      <div aria-label="Loading dashboard" className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((item) => <div key={item} className="h-28 animate-pulse rounded-lg border border-slate-200 bg-slate-100" />)}
        </div>
        <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-slate-100" />
      </div>
    )
  }

  if (query.isError) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-950">Unable to load dashboard</h2>
        <p className="mt-1 text-sm text-slate-500">{getApiErrorMessage(query.error, 'Assessment information could not be loaded.')}</p>
        <button
          type="button"
          onClick={() => query.refetch()}
          className="mt-4 inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="mr-2 h-4 w-4" /> Retry
        </button>
      </div>
    )
  }

  if (!query.data) {
    return null
  }

  const cards = [
    { label: 'Draft', value: query.data.draft, icon: FileEdit },
    { label: 'Published', value: query.data.published, icon: PackageCheck },
    { label: 'Archived', value: query.data.archived, icon: ClipboardCheck },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-950">Overview</h2>
        <p className="mt-1 text-sm text-slate-500">Assessment status summary</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon
          return (
            <section key={card.label} className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-500">{card.label}</p>
                  <p className="mt-2 text-2xl font-semibold text-slate-950">{card.value}</p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700"><Icon className="h-4 w-4" /></div>
              </div>
            </section>
          )
        })}
      </div>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="font-semibold text-slate-950">Recent assessments</h3>
            <p className="mt-0.5 text-sm text-slate-500">Latest assessment records</p>
          </div>
          <button
            type="button"
            disabled
            title="Assessment management is available in the next implementation phase"
            className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-400"
          >
            Create assessment — soon
          </button>
        </div>

        {query.data.recent.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="font-medium text-slate-800">No assessments yet</p>
            <p className="mt-1 text-sm text-slate-500">Assessment creation will become available in the next milestone phase.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {query.data.recent.map((assessment) => (
              <div key={assessment.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{assessment.title}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(assessment.created_at))}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${statusStyles[assessment.status]}`}>
                  {assessment.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
