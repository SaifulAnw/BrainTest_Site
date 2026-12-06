import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getApiErrorMessage } from '../../lib/api'
import {
  adminAttemptApi,
  type AdminAttemptListItem,
  type AdminAttemptQuestionAnalysis,
  type AdminAttemptScoreBucket,
  type AdminAttemptSummary,
} from '../../lib/attempt-api'
import { assessmentApi } from '../../lib/assessment-api'
import type { Assessment } from '../../types/assessment'

const DEFAULT_SUMMARY: AdminAttemptSummary = {
    total_attempts: 0,
    total_participants: 0,
    created_count: 0,
    in_progress_count: 0,
    submitted_count: 0,
    completed_attempts: 0,
    pending_grading_count: 0,
    expired_count: 0,
    terminated_count: 0,
    completion_rate: 0,
    average_percentage: 0,
    highest_percentage: 0,
    lowest_percentage: 0,
    pass_rate: 0,
    failure_rate: 0,
  }

const EMPTY_SCORE_DISTRIBUTION: AdminAttemptScoreBucket[] = [
  { label: '0–20%', participant_count: 0 },
  { label: '21–40%', participant_count: 0 },
  { label: '41–60%', participant_count: 0 },
  { label: '61–80%', participant_count: 0 },
  { label: '81–100%', participant_count: 0 },
]

function formatWib(value: string | null): string {
  if (!value) return '-'
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())
  const date = new Date(hasTz ? value.trim() : `${value.trim()}Z`)
  if (Number.isNaN(date.getTime())) return value
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date) + ' WIB'
  )
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'submitted':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
    case 'in_progress':
      return 'border-amber-200 bg-amber-50 text-amber-800'
    case 'expired':
    case 'terminated':
      return 'border-red-200 bg-red-50 text-red-700'
    default:
      return 'border-slate-200 bg-slate-100 text-slate-700'
  }
}

export function AttemptsPage() {
  const [rows, setRows] = useState<AdminAttemptListItem[]>([])
  const [summary, setSummary] = useState<AdminAttemptSummary>(DEFAULT_SUMMARY)
  const [scoreDistribution, setScoreDistribution] = useState<AdminAttemptScoreBucket[]>(EMPTY_SCORE_DISTRIBUTION)
  const [questionAnalysis, setQuestionAnalysis] = useState<AdminAttemptQuestionAnalysis[]>([])
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [searchInput, setSearchInput] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [assessmentId, setAssessmentId] = useState<string>('all')
  const [assessments, setAssessments] = useState<Assessment[]>([])
  const [dateFrom, setDateFrom] = useState<string>('')
  const [dateTo, setDateTo] = useState<string>('')
  const [refreshKey, setRefreshKey] = useState<number>(0)
  const [page, setPage] = useState<number>(1)
  const [total, setTotal] = useState<number>(0)
  const perPage = 20
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    assessmentApi
      .list({ page: 1, per_page: 100 })
      .then((res) => setAssessments(res.data.data))
      .catch(() => setAssessments([]))
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    adminAttemptApi
      .list({
        page,
        per_page: perPage,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        assessment_id: assessmentId !== 'all' ? assessmentId : undefined,
        search: searchQuery.trim() || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      })
      .then((res) => {
        if (!active) return
        const data = res.data
        setRows(Array.isArray(data?.items) ? data.items : [])
        setSummary(data?.summary ?? DEFAULT_SUMMARY)
        setScoreDistribution(data?.score_distribution ?? EMPTY_SCORE_DISTRIBUTION)
        setQuestionAnalysis(data?.question_analysis ?? [])
        setTotal(typeof data?.total === 'number' ? data.total : 0)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(getApiErrorMessage(err, 'Gagal memuat data attempts.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [page, statusFilter, searchQuery, assessmentId, dateFrom, dateTo, refreshKey])

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    setSearchQuery(searchInput)
  }

  const totalPages = Math.max(1, Math.ceil(total / perPage))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-950">Attempts & Analytics</h2>
          <p className="mt-1 text-sm text-slate-500">
            Pantau status pengerjaan peserta, skor, kelulusan, dan riwayat attempt.
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari nama / kode peserta..."
            aria-label="Cari nama atau kode peserta"
            className="h-9 w-52 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
          />
          <select
            aria-label="Filter status attempt"
            value={statusFilter}
            onChange={(e) => {
              setPage(1)
              setStatusFilter(e.target.value)
            }}
            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800"
          >
            <option value="all">Semua status</option>
            <option value="in_progress">in_progress</option>
            <option value="submitted">submitted</option>
            <option value="expired">expired</option>
            <option value="terminated">terminated</option>
          </select>
          <select
            aria-label="Filter assessment"
            value={assessmentId}
            onChange={(e) => {
              setPage(1)
              setAssessmentId(e.target.value)
            }}
            className="h-9 max-w-56 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800"
          >
            <option value="all">Semua assessment</option>
            {assessments.map((assessment) => (
              <option key={assessment.id} value={assessment.id}>{assessment.title}</option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Tanggal mulai"
            value={dateFrom}
            onChange={(e) => {
              setPage(1)
              setDateFrom(e.target.value)
            }}
            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800"
          />
          <input
            type="date"
            aria-label="Tanggal akhir"
            value={dateTo}
            onChange={(e) => {
              setPage(1)
              setDateTo(e.target.value)
            }}
            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800"
          />
          <button
            type="submit"
            className="h-9 rounded-md bg-slate-900 px-3.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Cari
          </button>
          <button
            type="button"
            onClick={() => setRefreshKey((key) => key + 1)}
            disabled={loading}
            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Refresh
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Total attempts</p>
          <p className="mt-2 text-2xl font-semibold text-slate-950">{summary.total_attempts}</p>
          <p className="mt-1 text-xs text-slate-500">{summary.total_participants} participants</p>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">In progress</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700">{summary.in_progress_count}</p>
          <p className="mt-1 text-xs text-slate-500">Expired: {summary.expired_count}</p>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Completed</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700">{summary.completed_attempts}</p>
          <p className="mt-1 text-xs text-slate-500">
            Completion: {summary.completion_rate.toFixed(1)}% · Pending grading: {summary.pending_grading_count ?? 0}
          </p>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Avg. score</p>
          <p className="mt-2 text-2xl font-semibold text-slate-950">
            {summary.average_percentage.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Pass {summary.pass_rate.toFixed(1)}% / Fail {summary.failure_rate.toFixed(1)}%
          </p>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section aria-labelledby="score-distribution-heading" className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 id="score-distribution-heading" className="font-semibold text-slate-950">Score Distribution</h3>
          <p className="mt-1 text-xs text-slate-500">Participants with finalized scores in the selected filters</p>
          <div className="mt-4 space-y-3">
            {scoreDistribution.map((bucket) => {
              const maxCount = Math.max(1, ...scoreDistribution.map((item) => item.participant_count))
              const width = (bucket.participant_count / maxCount) * 100
              return (
                <div key={bucket.label} className="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-3 text-sm">
                  <span className="text-slate-600">{bucket.label}</span>
                  <div
                    role="progressbar"
                    aria-label={`${bucket.label} score bucket`}
                    aria-valuemin={0}
                    aria-valuemax={maxCount}
                    aria-valuenow={bucket.participant_count}
                    className="h-2 overflow-hidden rounded-full bg-slate-100"
                  >
                    <div className="h-full rounded-full bg-indigo-600" style={{ width: `${width}%` }} />
                  </div>
                  <span className="text-right font-medium text-slate-800">{bucket.participant_count}</span>
                </div>
              )
            })}
          </div>
        </section>

        <section aria-labelledby="question-analysis-heading" className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 id="question-analysis-heading" className="font-semibold text-slate-950">Question Analysis</h3>
          <p className="mt-1 text-xs text-slate-500">Submitted attempts with a snapshot of each question</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-3 font-medium whitespace-nowrap">
                    Question
                  </th>
                  <th className="px-2 py-3 text-right font-medium whitespace-nowrap">
                    Type
                  </th>
                  <th className="px-2 py-3 text-right font-medium whitespace-nowrap">
                    Attempts
                  </th>
                  <th className="px-2 py-3 text-right font-medium whitespace-nowrap">
                    Graded
                  </th>
                  <th className="px-2 py-3 text-right font-medium whitespace-nowrap">
                    Pending
                  </th>
                  <th className="px-2 py-3 text-right font-medium whitespace-nowrap">
                    Correct
                  </th>
                  <th className="px-2 py-3 text-right font-medium whitespace-nowrap">
                    Wrong
                  </th>
                  <th className="px-2 py-3 text-right font-medium whitespace-nowrap">
                    Blank
                  </th>
                  <th className="pl-2 py-3 text-right font-medium whitespace-nowrap">
                    Performance
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {questionAnalysis.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="py-8 text-center text-slate-500"
                    >
                      No submitted question data for these filters.
                    </td>
                  </tr>
                ) : (
                  questionAnalysis.map((question) => (
                    <tr
                      key={`${question.question_id}-${question.question_text}`}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td
                        className="max-w-64 py-3 pr-3 text-slate-700"
                        title={question.question_text}
                      >
                        <span className="line-clamp-2">
                          {question.question_text}
                        </span>
                      </td>

                      <td className="px-2 py-3 text-right whitespace-nowrap text-slate-600">
                        {question.question_type === 'essay' ? 'Essay' : 'MC'}
                      </td>

                      <td className="px-2 py-3 text-right tabular-nums text-slate-700">
                        {question.attempt_count}
                      </td>

                      <td className="px-2 py-3 text-right tabular-nums text-emerald-700">
                        {question.graded_count}
                      </td>

                      <td className="px-2 py-3 text-right tabular-nums text-amber-700">
                        {question.pending_grading_count}
                      </td>

                      <td className="px-2 py-3 text-right tabular-nums text-emerald-700">
                        {question.correct_count}
                      </td>

                      <td className="px-2 py-3 text-right tabular-nums text-red-700">
                        {question.incorrect_count}
                      </td>

                      <td className="px-2 py-3 text-right tabular-nums text-amber-700">
                        {question.unanswered_count}
                      </td>

                      <td className="pl-2 py-3 text-right font-medium tabular-nums whitespace-nowrap text-slate-800">
                        {question.question_type === 'essay'
                          ? question.average_score === null
                            ? '-'
                            : `${question.average_score.toFixed(1)} pts`
                          : question.correct_percentage === null
                            ? '-'
                            : `${question.correct_percentage.toFixed(1)}%`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-4 py-3">Participant</th>
                <th className="px-4 py-3">Assessment</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Passed</th>
                <th className="px-4 py-3">Submitted (WIB)</th>
                <th className="px-4 py-3 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Memuat data attempt...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Belum ada data attempt yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{row.participant_name}</div>
                      {row.participant_code && (
                        <div className="text-xs text-slate-500">{row.participant_code}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{row.assessment_title}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(row.status)}`}
                      >
                        {row.status}
                      </span>
                      {row.status === 'submitted' && (
                        <div className="mt-1 text-xs text-slate-500">
                          {row.submission_type === 'timeout' ? 'Auto (deadline)' : 'Manual'}
                        </div>
                      )}
                      {row.grading_status === 'pending' && (
                        <div className="mt-1 text-xs font-medium text-amber-700">Pending grading</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-800">
                      {row.total_score !== null && row.max_possible_score !== null
                        ? `${row.total_score}/${row.max_possible_score} (${row.percentage ?? 0}%)`
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">
                      {row.passed === true ? (
                        <span className="text-emerald-700">Passed</span>
                      ) : row.passed === false ? (
                        <span className="text-red-700">Failed</span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatWib(row.submitted_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/admin/attempts/${row.id}`}
                        className="text-xs font-medium text-slate-900 underline hover:text-slate-600"
                      >
                        Lihat
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
          <span>
            Menampilkan {rows.length} dari {total} attempt
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Prev
            </button>
            <span>
              Halaman {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}