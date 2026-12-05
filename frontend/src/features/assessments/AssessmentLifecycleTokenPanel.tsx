import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, Copy, KeyRound, RefreshCw, Send, ShieldAlert, ToggleLeft, ToggleRight, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { getApiErrorMessage } from '../../lib/api'
import { assessmentApi } from '../../lib/assessment-api'
import type { AccessToken, Assessment } from '../../types/assessment'

export function AssessmentLifecycleTokenPanel({ assessment }: { assessment: Assessment }) {
  const queryClient = useQueryClient()
  const [publishOpen, setPublishOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [unpublishOpen, setUnpublishOpen] = useState(false)
  const [generateOpen, setGenerateOpen] = useState(false)
  const [deleteToken, setDeleteToken] = useState<AccessToken | null>(null)
  const [rawToken, setRawToken] = useState<string | null>(null)
  const [tokenLabel, setTokenLabel] = useState('')
  const [tokenExpiresAt, setTokenExpiresAt] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const readinessQuery = useQuery({
    queryKey: ['assessment-questions', assessment.id],
    queryFn: () => assessmentApi.listQuestions(assessment.id).then((response) => response.data),
  })

  const tokensQuery = useQuery({
    queryKey: ['assessment-tokens', assessment.id],
    queryFn: () => assessmentApi.listTokens(assessment.id).then((response) => response.data),
  })

  const invalidateLifecycle = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['assessment', assessment.id] }),
      queryClient.invalidateQueries({ queryKey: ['assessments'] }),
      queryClient.invalidateQueries({ queryKey: ['assessment-questions', assessment.id] }),
    ])
  }

  const publishMutation = useMutation({
    mutationFn: () => assessmentApi.publish(assessment.id),
    onSuccess: async () => {
      setPublishOpen(false)
      setFeedback({ type: 'success', message: 'Assessment published.' })
      await invalidateLifecycle()
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to publish assessment.') }),
  })

  const unpublishMutation = useMutation({
    mutationFn: () => assessmentApi.unpublish(assessment.id),
    onSuccess: async () => {
      setUnpublishOpen(false)
      setFeedback({ type: 'success', message: 'Assessment moved to Draft.' })
      await invalidateLifecycle()
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to unpublish assessment.') }),
  })

  const archiveMutation = useMutation({
    mutationFn: () => assessmentApi.archive(assessment.id),
    onSuccess: async () => {
      setArchiveOpen(false)
      setFeedback({ type: 'success', message: 'Assessment archived.' })
      await invalidateLifecycle()
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to archive assessment.') }),
  })

  const generateMutation = useMutation({
    mutationFn: () => assessmentApi.generateToken(assessment.id, {
      label: tokenLabel.trim() || null,
      expires_at: tokenExpiresAt ? new Date(tokenExpiresAt).toISOString() : null,
    }),
    onSuccess: async (response) => {
      setGenerateOpen(false)
      setTokenLabel('')
      setTokenExpiresAt('')
      setRawToken(response.data.token)
      setFeedback({ type: 'success', message: 'Access token generated.' })
      await queryClient.invalidateQueries({ queryKey: ['assessment-tokens', assessment.id] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to generate access token.') }),
  })

  const toggleMutation = useMutation({
    mutationFn: ({ token, isActive }: { token: AccessToken; isActive: boolean }) =>
      assessmentApi.toggleToken(assessment.id, token.id, isActive),
    onSuccess: async () => {
      setFeedback({ type: 'success', message: 'Token status updated.' })
      await queryClient.invalidateQueries({ queryKey: ['assessment-tokens', assessment.id] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to update token status.') }),
  })

  const deleteMutation = useMutation({
    mutationFn: (tokenId: string) => assessmentApi.deleteToken(assessment.id, tokenId),
    onSuccess: async () => {
      setDeleteToken(null)
      setFeedback({ type: 'success', message: 'Access token deleted.' })
      await queryClient.invalidateQueries({ queryKey: ['assessment-tokens', assessment.id] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error, 'Unable to delete access token.') }),
  })

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setFeedback({ type: 'success', message: `${label} copied.` })
    } catch {
      setFeedback({ type: 'error', message: `Unable to copy ${label.toLowerCase()}.` })
    }
  }

  const lifecycleMutationPending = publishMutation.isPending || unpublishMutation.isPending || archiveMutation.isPending
  const ready = readinessQuery.data?.ready === true
  const readinessIssues = readinessQuery.data?.issues ?? []

  return (
    <div className="space-y-6">
      {feedback && (
        <div role="status" className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
          <span>{feedback.message}</span>
          <button type="button" aria-label="Dismiss lifecycle message" onClick={() => setFeedback(null)} className="rounded p-1"><X className="h-4 w-4" /></button>
        </div>
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-semibold text-slate-950">Lifecycle</h3>
            <p className="mt-1 text-sm text-slate-500">Current status: <span className="font-medium capitalize text-slate-800">{assessment.status}</span></p>
          </div>
          {assessment.status === 'archived' && <span className="rounded border border-slate-200 bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">Read-only</span>}
        </div>

        {assessment.status === 'draft' && (
          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-slate-500" /><p className="text-sm font-medium">Publish readiness</p></div>
            {readinessQuery.isLoading ? (
              <p className="mt-2 text-sm text-slate-500">Checking assessment configuration...</p>
            ) : readinessQuery.isError ? (
              <div role="alert" className="mt-2 text-sm text-red-700"><p>{getApiErrorMessage(readinessQuery.error)}</p><button type="button" onClick={() => readinessQuery.refetch()} className="mt-2 h-8 rounded border px-3"><RefreshCw className="mr-1 inline h-3 w-3" />Retry</button></div>
            ) : ready ? (
              <p className="mt-2 text-sm text-emerald-700">Assessment configuration is ready to publish.</p>
            ) : (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">{readinessIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {assessment.status === 'draft' && (
            <>
              <button type="button" disabled={lifecycleMutationPending || readinessQuery.isLoading || readinessQuery.isError || !ready} onClick={() => setPublishOpen(true)} className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3 text-sm font-medium text-white disabled:opacity-50"><Send className="mr-2 h-4 w-4" />Publish</button>
              <button type="button" disabled={lifecycleMutationPending} onClick={() => setArchiveOpen(true)} className="inline-flex h-9 items-center rounded-md border px-3 text-sm disabled:opacity-50"><Archive className="mr-2 h-4 w-4" />Archive</button>
            </>
          )}
          {assessment.status === 'published' && (
            <>
              <button type="button" disabled={lifecycleMutationPending} onClick={() => setArchiveOpen(true)} className="inline-flex h-9 items-center rounded-md border px-3 text-sm disabled:opacity-50"><Archive className="mr-2 h-4 w-4" />Archive</button>
              <button type="button" disabled={lifecycleMutationPending} onClick={() => setUnpublishOpen(true)} className="inline-flex h-9 items-center rounded-md border px-3 text-sm disabled:opacity-50">Move to Draft</button>
            </>
          )}
        </div>
      </section>

      {assessment.status !== 'archived' && (
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-4">
            <div><h3 className="font-semibold text-slate-950">Participant access tokens</h3><p className="mt-1 text-sm text-slate-500">Generate and manage access tokens for this assessment.</p></div>
            <button type="button" disabled={generateMutation.isPending} onClick={() => setGenerateOpen(true)} className="inline-flex h-9 items-center rounded-md border px-3 text-sm disabled:opacity-50"><KeyRound className="mr-2 h-4 w-4" />Generate token</button>
          </div>

          {tokensQuery.isLoading ? (
            <div aria-label="Loading assessment tokens" className="mt-4 h-16 animate-pulse rounded border bg-slate-100" />
          ) : tokensQuery.isError ? (
            <div role="alert" className="mt-4 rounded border border-red-200 bg-red-50 p-4 text-sm"><p>Unable to load access tokens</p><p className="mt-1 text-slate-600">{getApiErrorMessage(tokensQuery.error)}</p><button type="button" onClick={() => tokensQuery.refetch()} className="mt-3 h-8 rounded border px-3"><RefreshCw className="mr-1 inline h-3 w-3" />Retry</button></div>
          ) : tokensQuery.data?.length === 0 ? (
            <div className="mt-4 rounded-md border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">No access tokens have been generated.</div>
          ) : (
            <div className="mt-4 divide-y rounded-md border border-slate-200">
              {tokensQuery.data?.map((token) => (
                <div key={token.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1"><p className="text-sm font-medium text-slate-900">{token.label || 'Untitled token'}</p><p className="mt-1 text-xs text-slate-500">Created {new Date(token.created_at).toLocaleString()}{token.expires_at ? ` · Expires ${new Date(token.expires_at).toLocaleString()}` : ''}</p></div>
                  <span className={`w-fit rounded border px-2 py-1 text-xs font-medium ${token.is_active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{token.is_active ? 'Active' : 'Inactive'}</span>
                  <button type="button" aria-label={`${token.is_active ? 'Deactivate' : 'Activate'} ${token.label || 'token'}`} disabled={toggleMutation.isPending || deleteMutation.isPending} onClick={() => toggleMutation.mutate({ token, isActive: !token.is_active })} className="rounded p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50">{token.is_active ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}</button>
                  <button type="button" aria-label={`Delete ${token.label || 'token'}`} disabled={toggleMutation.isPending || deleteMutation.isPending} onClick={() => setDeleteToken(token)} className="rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {publishOpen && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="publish-assessment-title" className="w-full max-w-md rounded-lg bg-white p-6"><h3 id="publish-assessment-title" className="text-lg font-semibold">Publish assessment?</h3><p className="mt-2 text-sm text-slate-500">The assessment will become Published. Questions can no longer be edited or removed through the builder.</p><div className="mt-6 flex justify-end gap-3"><button type="button" disabled={publishMutation.isPending} onClick={() => setPublishOpen(false)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={publishMutation.isPending || !ready} onClick={() => publishMutation.mutate()} className="h-9 rounded-md bg-slate-900 px-3 text-sm text-white disabled:opacity-60">{publishMutation.isPending ? 'Publishing...' : 'Publish assessment'}</button></div></div></div>
      )}

      {archiveOpen && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="archive-assessment-title" className="w-full max-w-md rounded-lg bg-white p-6"><h3 id="archive-assessment-title" className="text-lg font-semibold">Archive assessment?</h3><p className="mt-2 text-sm text-slate-500">Archiving makes the assessment read-only. The action may be blocked while active attempts exist.</p><div className="mt-6 flex justify-end gap-3"><button type="button" disabled={archiveMutation.isPending} onClick={() => setArchiveOpen(false)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={archiveMutation.isPending} onClick={() => archiveMutation.mutate()} className="h-9 rounded-md bg-amber-700 px-3 text-sm text-white disabled:opacity-60">{archiveMutation.isPending ? 'Archiving...' : 'Archive assessment'}</button></div></div></div>
      )}

      {unpublishOpen && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="unpublish-assessment-title" className="w-full max-w-md rounded-lg bg-white p-6"><h3 id="unpublish-assessment-title" className="text-lg font-semibold">Move assessment to Draft?</h3><p className="mt-2 text-sm text-slate-500">The action may be blocked if the assessment has active attempts.</p><div className="mt-6 flex justify-end gap-3"><button type="button" disabled={unpublishMutation.isPending} onClick={() => setUnpublishOpen(false)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={unpublishMutation.isPending} onClick={() => unpublishMutation.mutate()} className="h-9 rounded-md bg-slate-900 px-3 text-sm text-white disabled:opacity-60">{unpublishMutation.isPending ? 'Moving...' : 'Move to Draft'}</button></div></div></div>
      )}

      {generateOpen && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="generate-token-title" className="w-full max-w-md rounded-lg bg-white p-6"><h3 id="generate-token-title" className="text-lg font-semibold">Generate access token</h3><div className="mt-4 space-y-4"><div><label htmlFor="token-label" className="mb-1.5 block text-sm font-medium">Label</label><input id="token-label" value={tokenLabel} onChange={(event) => setTokenLabel(event.target.value)} className="h-10 w-full rounded-md border px-3 text-sm" placeholder="Optional label" /></div><div><label htmlFor="token-expiration" className="mb-1.5 block text-sm font-medium">Expiration</label><input id="token-expiration" type="datetime-local" value={tokenExpiresAt} onChange={(event) => setTokenExpiresAt(event.target.value)} className="h-10 w-full rounded-md border px-3 text-sm" /></div></div><div className="mt-6 flex justify-end gap-3"><button type="button" disabled={generateMutation.isPending} onClick={() => setGenerateOpen(false)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={generateMutation.isPending} onClick={() => generateMutation.mutate()} className="h-9 rounded-md bg-slate-900 px-3 text-sm text-white disabled:opacity-60">{generateMutation.isPending ? 'Generating...' : 'Generate access token'}</button></div></div></div>
      )}

      {rawToken && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="raw-token-title" className="w-full max-w-lg rounded-lg bg-white p-6"><h3 id="raw-token-title" className="text-lg font-semibold">New access token</h3><div role="alert" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">This raw token may not be recoverable after closing this dialog.</div><div className="mt-4 rounded-md border bg-slate-50 px-3 py-3"><code className="break-all text-sm">{rawToken}</code></div><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setRawToken(null)} className="h-9 rounded-md border px-3 text-sm">Close</button><button type="button" onClick={() => copyText(rawToken, 'Token')} className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3 text-sm text-white"><Copy className="mr-2 h-4 w-4" />Copy token</button></div></div></div>
      )}

      {deleteToken && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4"><div role="dialog" aria-modal="true" aria-labelledby="delete-token-title" className="w-full max-w-md rounded-lg bg-white p-6"><h3 id="delete-token-title" className="text-lg font-semibold">Delete access token?</h3><p className="mt-2 text-sm text-slate-500">“{deleteToken.label || 'Untitled token'}” will be permanently deleted.</p><div className="mt-6 flex justify-end gap-3"><button type="button" disabled={deleteMutation.isPending} onClick={() => setDeleteToken(null)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deleteToken.id)} className="h-9 rounded-md bg-red-600 px-3 text-sm text-white disabled:opacity-60">{deleteMutation.isPending ? 'Deleting...' : 'Delete token'}</button></div></div></div>
      )}
    </div>
  )
}
