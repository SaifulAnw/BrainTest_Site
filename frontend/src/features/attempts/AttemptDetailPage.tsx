import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { adminAttemptApi, type AdminAttemptDetailResponse } from '../../lib/attempt-api'

function parseUtcDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
  const date = new Date(hasTz ? trimmed : `${trimmed}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatWib(value: string | null | undefined): string {
  if (!value) return '-'
  const date = parseUtcDate(value)
  if (!date) return value
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(date) + ' WIB'
  )
}

function formatDurationSeconds(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || Number.isNaN(totalSeconds)) {
    return '-'
  }
  const sec = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(sec / 3600)
  const minutes = Math.floor((sec % 3600) / 60)
  const seconds = sec % 60

  if (hours > 0) {
    return `${hours} jam ${minutes} mnt ${seconds} dtk`
  }
  if (minutes > 0) {
    return `${minutes} mnt ${seconds} dtk`
  }
  return `${seconds} dtk`
}

function getTotalDurationLabel(
  totalDurationSeconds: number | null | undefined,
  startedAt: string | null,
  submittedAt: string | null,
  status: string,
): { value: string; note: string } {
  if (
    totalDurationSeconds !== null &&
    totalDurationSeconds !== undefined &&
    !Number.isNaN(totalDurationSeconds)
  ) {
    return {
      value: formatDurationSeconds(totalDurationSeconds),
      note: 'Tercatat pada attempt',
    }
  }

  const start = parseUtcDate(startedAt)
  if (!start) {
    return { value: '-', note: 'Waktu mulai belum tercatat' }
  }

  const end = parseUtcDate(submittedAt)
  if (end) {
    const diffSec = Math.max(0, (end.getTime() - start.getTime()) / 1000)
    return {
      value: formatDurationSeconds(diffSec),
      note: 'Dihitung dari mulai s/d submit',
    }
  }

  if (status === 'in_progress') {
    const elapsedSec = Math.max(0, (Date.now() - start.getTime()) / 1000)
    return {
      value: formatDurationSeconds(elapsedSec),
      note: 'Berjalan (belum submit)',
    }
  }

  return { value: '-', note: 'Durasi belum tercatat' }
}

function getAnswerStatusLabel(
  isCorrect: boolean | null,
  selectedOptionId: string | null,
  submitted: boolean,
): { label: string; badgeClass: string } {
  if (isCorrect === true) {
    return {
      label: 'Benar',
      badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    }
  }
  if (!selectedOptionId || selectedOptionId.trim() === '') {
    return {
      label: submitted ? 'Kosong' : 'Belum dijawab',
      badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    }
  }
  if (isCorrect === false) {
    return {
      label: 'Salah',
      badgeClass: 'border-red-200 bg-red-50 text-red-700',
    }
  }
  return {
    label: 'Belum dinilai',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
  }
}

export function AttemptDetailPage() {
  const { attemptId } = useParams<{ attemptId: string }>()
  const [detail, setDetail] = useState<AdminAttemptDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [gradeInputs, setGradeInputs] = useState<Record<string, { score: string; feedback: string }>>({})
  const [gradingQuestionId, setGradingQuestionId] = useState<string | null>(null)
  const [gradingError, setGradingError] = useState<string | null>(null)

  useEffect(() => {
    if (!attemptId) {
      setError('ID attempt tidak ditemukan pada URL.')
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    setError(null)

    adminAttemptApi
      .getDetail(attemptId)
      .then((res) => {
        if (!active) return
        setDetail(res.data)
      })
      .catch((err: unknown) => {
        if (!active) return
        const msg =
          (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
          'Gagal memuat detail attempt.'
        setError(msg)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [attemptId])

  async function saveGrade(question: AdminAttemptDetailResponse['questions'][number]) {
    if (!attemptId) return
    const input = gradeInputs[question.question_id] ?? {
      score: question.score_earned === null ? '' : String(question.score_earned),
      feedback: question.grading_feedback ?? '',
    }
    const score = Number(input.score)
    if (!Number.isInteger(score) || score < 0 || score > question.points) {
      setGradingError(`Nilai harus berupa angka bulat antara 0 dan ${question.points}.`)
      return
    }

    setGradingQuestionId(question.question_id)
    setGradingError(null)
    try {
      await adminAttemptApi.gradeQuestion(attemptId, question.question_id, {
        score,
        feedback: input.feedback || null,
      })
      const refreshed = await adminAttemptApi.getDetail(attemptId)
      setDetail(refreshed.data)
      setGradeInputs((previous) => {
        const next = { ...previous }
        delete next[question.question_id]
        return next
      })
    } catch (error: unknown) {
      const response = (
        error as { response?: { data?: { error?: { message?: string }; detail?: string } } }
      )?.response
      setGradingError(response?.data?.error?.message ?? response?.data?.detail ?? 'Gagal menyimpan nilai Essay.')
    } finally {
      setGradingQuestionId(null)
    }
  }

  if (loading) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Memuat detail attempt...
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="space-y-4 rounded-lg border border-red-200 bg-white p-6">
        <p className="text-sm text-red-700">{error || 'Detail attempt tidak ditemukan.'}</p>
        <Link to="/admin/attempts" className="text-sm font-medium text-slate-900 underline">
          Kembali ke daftar attempts
        </Link>
      </div>
    )
  }

  const { attempt, questions } = detail
  const totalDuration = getTotalDurationLabel(
    attempt.total_duration_seconds,
    attempt.started_at,
    attempt.submitted_at,
    attempt.status,
  )

  const estimatedQuestionSeconds = new Map<string, number>()
  const startMs = parseUtcDate(attempt.started_at)?.getTime() ?? null
  const answeredSorted = questions
    .map((q) => ({ id: q.question_id, ms: parseUtcDate(q.responded_at)?.getTime() ?? null }))
    .filter((item): item is { id: string; ms: number } => item.ms !== null)
    .sort((a, b) => a.ms - b.ms)

  let prevMs = startMs
  for (const item of answeredSorted) {
    if (prevMs !== null) {
      estimatedQuestionSeconds.set(item.id, Math.max(0, Math.round((item.ms - prevMs) / 1000)))
    }
    prevMs = item.ms
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link to="/admin/attempts" className="text-xs font-medium text-slate-500 hover:text-slate-900">
            ← Kembali ke Attempts
          </Link>
          <h2 className="mt-1 text-xl font-semibold text-slate-950">{attempt.participant_name}</h2>
          <p className="text-sm text-slate-500">
            {attempt.assessment_title} · Attempt ID:{' '}
            <span className="font-mono text-xs">{attempt.id}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">
            {attempt.status}
          </span>
          {attempt.status === 'submitted' && (
            <span className="text-xs text-slate-500">
              {attempt.submission_type === 'timeout' ? 'Auto-submitted (deadline)' : 'Submitted manually'}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Score</div>
          <div className="mt-1 text-lg font-semibold text-slate-950">
            {attempt.total_score !== null && attempt.max_possible_score !== null
              ? `${attempt.total_score} / ${attempt.max_possible_score} (${attempt.percentage ?? 0}%)`
              : attempt.grading_status === 'pending' ? 'Menunggu penilaian Essay' : '-'}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Durasi Pengerjaan</div>
          <div className="mt-1 text-lg font-semibold text-slate-950">{totalDuration.value}</div>
          <div className="mt-0.5 text-xs text-slate-500">{totalDuration.note}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Started (WIB)</div>
          <div className="mt-1 text-sm font-medium text-slate-800">{formatWib(attempt.started_at)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Deadline (WIB)</div>
          <div className="mt-1 text-sm font-medium text-slate-800">{formatWib(attempt.deadline)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Submitted (WIB)</div>
          <div className="mt-1 text-sm font-medium text-slate-800">{formatWib(attempt.submitted_at)}</div>
        </div>
      </div>

      <section aria-labelledby="integrity-heading" className="space-y-3">
        <h3 id="integrity-heading" className="text-base font-semibold text-slate-950">
          Integrity monitoring
        </h3>
        <p className="text-xs text-slate-500">
          Event merupakan sinyal yang dilaporkan browser peserta dan tidak dapat dianggap sebagai bukti yang tahan manipulasi.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Violation count</div>
            <div className="mt-1 text-lg font-semibold text-slate-950">{detail.violation_count}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Review status</div>
            <div className="mt-1 text-lg font-semibold capitalize text-slate-950">
              {detail.integrity_review_status.replace(/_/g, ' ')}
            </div>
          </div>
        </div>
        {detail.integrity_events.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
            Belum ada integrity event yang tercatat.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {detail.integrity_events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {event.event_type.replace(/_/g, ' ')}
                  </p>
                  <p className="text-xs text-slate-500">{formatWib(event.occurred_at)}</p>
                </div>
                <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium capitalize text-amber-800">
                  {event.severity}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="space-y-3">
        <h3 className="text-base font-semibold text-slate-950">
          Snapshot Soal & Jawaban ({questions.length})
        </h3>
        {gradingError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{gradingError}</p>}
        {questions.map((q, idx) => {
          const blankEssayNotRequired =
            q.question_type === 'essay' &&
            q.grading_status === 'not_required' &&
            !(q.answer_text ?? '').trim()
          const statusInfo = q.question_type === 'essay'
            ? q.grading_status === 'graded'
              ? { label: 'Sudah dinilai', badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700' }
              : blankEssayNotRequired
                ? { label: 'Tidak perlu dinilai', badgeClass: 'border-slate-200 bg-slate-100 text-slate-700' }
              : { label: 'Menunggu penilaian', badgeClass: 'border-amber-200 bg-amber-50 text-amber-800' }
            : getAnswerStatusLabel(q.is_correct, q.selected_option_id, attempt.status === 'submitted')
          const gradeInput = gradeInputs[q.question_id] ?? {
            score: q.score_earned === null ? '' : String(q.score_earned),
            feedback: q.grading_feedback ?? '',
          }
          const recordedSec =
            q.time_spent_seconds !== null &&
            q.time_spent_seconds !== undefined &&
            q.time_spent_seconds > 0
              ? q.time_spent_seconds
              : null
          const fallbackSec = estimatedQuestionSeconds.get(q.question_id) ?? null

          const questionDurationText =
            recordedSec !== null
              ? formatDurationSeconds(recordedSec)
              : fallbackSec !== null
                ? `~${formatDurationSeconds(fallbackSec)} (estimasi)`
                : 'Belum tercatat'

          return (
            <div key={q.question_id} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    Soal #{idx + 1} · {q.points} pts
                  </span>
                  <span>Durasi soal: {questionDurationText}</span>
                  {q.responded_at && <span>Dijawab: {formatWib(q.responded_at)}</span>}
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusInfo.badgeClass}`}
                  >
                    {statusInfo.label}
                  </span>
                  <span className="font-medium text-slate-800">
                    {q.score_earned !== null ? `(${q.score_earned} pts)` : ''}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-sm font-medium text-slate-900">{q.question_text}</p>
              {q.question_type === 'essay' ? (
                <>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                    Jawaban peserta: <span className="font-medium">{q.answer_text?.trim() ? q.answer_text : 'Tidak dijawab'}</span>
                  </p>
                  {blankEssayNotRequired && (
                    <p className="mt-1 text-xs text-slate-500">Jawaban kosong diberi nilai 0 otomatis.</p>
                  )}
                  {q.reference_answer && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">Reference answer: <span className="font-medium">{q.reference_answer}</span></p>}
                  {q.rubric && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">Rubric: <span className="font-medium">{q.rubric}</span></p>}
                  {q.grading_feedback && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">Feedback: <span className="font-medium">{q.grading_feedback}</span></p>}
                  {q.graded_at && <p className="mt-1 text-xs text-slate-500">Dinilai oleh Admin {q.graded_by} · {formatWib(q.graded_at)}</p>}
                  {attempt.status === 'submitted' && !blankEssayNotRequired ? (
                    <div className="mt-4 grid gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
                      <label className="text-sm font-medium text-slate-800">
                        Nilai (maks. {q.points})
                        <input
                          aria-label={`Nilai essay ${idx + 1}`}
                          type="number"
                          min={0}
                          max={q.points}
                          step={1}
                          value={gradeInput.score}
                          onChange={(event) => setGradeInputs((previous) => ({
                            ...previous,
                            [q.question_id]: { ...gradeInput, score: event.target.value },
                          }))}
                          className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                        />
                      </label>
                      <label className="text-sm font-medium text-slate-800">
                        Feedback
                        <textarea
                          aria-label={`Feedback essay ${idx + 1}`}
                          rows={3}
                          value={gradeInput.feedback}
                          onChange={(event) => setGradeInputs((previous) => ({
                            ...previous,
                            [q.question_id]: { ...gradeInput, feedback: event.target.value },
                          }))}
                          className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={gradingQuestionId !== null}
                        onClick={() => void saveGrade(q)}
                        className="h-9 justify-self-start rounded-md bg-slate-900 px-3 text-sm font-medium text-white disabled:opacity-60"
                      >
                        {gradingQuestionId === q.question_id ? 'Menyimpan...' : q.grading_status === 'graded' ? 'Perbarui nilai' : 'Simpan nilai'}
                      </button>
                    </div>
                  ) : <p className="mt-3 text-xs text-slate-500">Penilaian tersedia setelah peserta mengirim attempt.</p>}
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm text-slate-700">
                    Jawaban peserta: <span className="font-medium">{q.selected_option_text ?? (q.selected_option_id ? 'Teks opsi tidak tersedia pada snapshot.' : 'Tidak dijawab')}</span>
                  </p>
                  {q.answer_key_available ? (
                <p className="mt-1 text-sm text-slate-700">
                  Kunci jawaban historis: <span className="font-medium">{q.correct_option_text ?? 'Tidak ditemukan di snapshot.'}</span>
                </p>
                  ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Kunci jawaban historis tidak tersedia untuk attempt ini.
                </p>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}