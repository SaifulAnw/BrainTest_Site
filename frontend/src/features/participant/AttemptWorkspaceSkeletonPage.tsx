import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getApiErrorMessage } from '../../lib/api';
import {
  getParticipantAttemptState,
  recordParticipantIntegrityEvent,
  saveParticipantAnswer,
  submitParticipantAttempt,
} from '../../lib/participant-api';
import {
  getAttemptSessionToken,
  loadPersistedAttemptSession,
} from '../../lib/participant-session';
import type {
  ParticipantAttemptInfo,
  IntegrityEventType,
  SnapshotOption,
  SnapshotQuestion,
  SubmitAttemptResponse,
} from '../../types/participant';

interface AttemptLocationState {
  attempt?: ParticipantAttemptInfo;
  questions?: SnapshotQuestion[];
  resumed?: boolean;
  sessionToken?: string | null;
  sessionPersistenceWarning?: string | null;
}

interface PersistedWorkspaceState {
  selectedAnswers?: Record<string, string>;
  essayAnswers?: Record<string, string>;
  submitResult?: SubmitAttemptResponse | null;
  questionElapsedSeconds?: Record<string, number>;
}

function getWorkspaceMetaKey(attemptId: string): string {
  return `braintest_m4_workspace:${attemptId}`;
}

function getParticipantErrorMessage(error: unknown, fallback: string): string {
  const response = (
    error as {
      response?: {
        data?: {
          error?: { message?: string };
          detail?: string;
        };
      };
    }
  )?.response;
  return (
    response?.data?.error?.message ??
    response?.data?.detail ??
    getApiErrorMessage(error, fallback)
  );
}

function loadWorkspaceMeta(attemptId: string): PersistedWorkspaceState {
  try {
    const raw = window.sessionStorage.getItem(getWorkspaceMetaKey(attemptId));
    if (!raw) return {};
    return JSON.parse(raw) as PersistedWorkspaceState;
  } catch {
    return {};
  }
}

function saveWorkspaceMeta(attemptId: string, meta: PersistedWorkspaceState): void {
  try {
    window.sessionStorage.setItem(getWorkspaceMetaKey(attemptId), JSON.stringify(meta));
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

function syncPersistedAttemptStatus(
  attemptId: string,
  nextStatus: string,
  attemptFallback: ParticipantAttemptInfo,
  questionsFallback: SnapshotQuestion[],
): void {
  try {
    const storageKey = `braintest_m4_session:${attemptId}`;
    const raw = window.sessionStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const currentAttempt = (parsed.attempt as Record<string, unknown> | undefined) ?? {};
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          ...parsed,
          attempt: {
            ...currentAttempt,
            status: nextStatus,
          },
        }),
      );
      return;
    }

    const token = getAttemptSessionToken(attemptId);
    if (token) {
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          session_token: token,
          attempt: {
            ...attemptFallback,
            status: nextStatus,
          },
          questions: questionsFallback,
        }),
      );
    }
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

function formatWibDateTime(value: string | null | undefined): string {
  if (!value) return '-';
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim());
  const normalized = hasTimezone ? value.trim() : `${value.trim()}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return value;

  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(parsed) + ' WIB'
  );
}

function createIntegrityEventId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function AttemptWorkspaceSkeletonPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const location = useLocation();
  const state = (location.state as AttemptLocationState | null) ?? null;

  const sessionData = useMemo(() => {
    if (state?.attempt && state?.questions) {
      return {
        attempt: state.attempt,
        questions: state.questions,
        resumed: Boolean(state.resumed),
      };
    }
    if (!attemptId) return null;
    const persisted = loadPersistedAttemptSession(attemptId);
    if (!persisted) return null;
    return {
      attempt: persisted.attempt,
      questions: persisted.questions,
      resumed: true,
    };
  }, [attemptId, state]);

  const initialMeta = useMemo(
    () => (attemptId ? loadWorkspaceMeta(attemptId) : {}),
    [attemptId],
  );

  const storedSessionToken = attemptId ? getAttemptSessionToken(attemptId) : null;
  const sessionToken = state?.sessionToken ?? storedSessionToken;
  const sessionPersistenceWarning = state?.sessionPersistenceWarning ?? null;
  const fullscreenSupported = Boolean(
    typeof document !== 'undefined' &&
    document.fullscreenEnabled &&
    typeof document.documentElement.requestFullscreen === 'function',
  );
  const [fullscreenUnavailable, setFullscreenUnavailable] = useState(false);
  const fullscreenAvailable = fullscreenSupported && !fullscreenUnavailable;

  const [attemptInfo, setAttemptInfo] = useState<ParticipantAttemptInfo | null>(
    () => sessionData?.attempt ?? null,
  );
  const [questionsList, setQuestionsList] = useState<SnapshotQuestion[]>(
    () => sessionData?.questions ?? [],
  );
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>(
    () => initialMeta.selectedAnswers ?? {},
  );
  const [essayAnswers, setEssayAnswers] = useState<Record<string, string>>(
    () => initialMeta.essayAnswers ?? {},
  );
  const [questionElapsedSeconds, setQuestionElapsedSeconds] = useState<Record<string, number>>(
    () => initialMeta.questionElapsedSeconds ?? {},
  );
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
  const [pageVisible, setPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible',
  );
  const [fullscreenActive, setFullscreenActive] = useState<boolean>(() =>
    typeof document === 'undefined' ? false : Boolean(document.fullscreenElement),
  );
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<SubmitAttemptResponse | null>(
    () => initialMeta.submitResult ?? null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [integrityMessage, setIntegrityMessage] = useState<string | null>(null);
  const hasEnteredFullscreen = useRef(false);

  useEffect(() => {
    setSelectedAnswers(initialMeta.selectedAnswers ?? {});
    setEssayAnswers(initialMeta.essayAnswers ?? {});
    setSubmitResult(initialMeta.submitResult ?? null);
    setQuestionElapsedSeconds(initialMeta.questionElapsedSeconds ?? {});
  }, [initialMeta]);

  useEffect(() => {
    if (!attemptId || !sessionToken) return;
    let active = true;

    getParticipantAttemptState(attemptId, sessionToken)
      .then((remoteState) => {
        if (!active) return;
        setAttemptInfo(remoteState.attempt);
        setQuestionsList(remoteState.questions);

        const mappedAnswers: Record<string, string> = {};
        const mappedEssayAnswers: Record<string, string> = {};
        for (const item of remoteState.saved_answers) {
          if (item.selected_option_id) {
            mappedAnswers[item.question_id] = item.selected_option_id;
          }
          if (item.answer_text !== null && item.answer_text !== undefined) {
            mappedEssayAnswers[item.question_id] = item.answer_text;
          }
        }
        setSelectedAnswers(mappedAnswers);
        setEssayAnswers(mappedEssayAnswers);
        setSubmitResult(remoteState.submission);
        setErrorMsg(null);
        setSaveFeedback(null);

        const currentElapsed = loadWorkspaceMeta(attemptId).questionElapsedSeconds ?? {};
        saveWorkspaceMeta(attemptId, {
          selectedAnswers: mappedAnswers,
          essayAnswers: mappedEssayAnswers,
          submitResult: remoteState.submission,
          questionElapsedSeconds: currentElapsed,
        });
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMsg(
            `Gagal menyinkronkan jawaban dengan server: ${getParticipantErrorMessage(error, 'Silakan coba lagi.')}`,
          );
        }
      });

    return () => {
      active = false;
    };
  }, [attemptId, sessionToken]);

  const currentAttempt = attemptInfo ?? sessionData?.attempt ?? null;
  const currentQuestions = useMemo(
    () => (questionsList.length > 0 ? questionsList : (sessionData?.questions ?? [])),
    [questionsList, sessionData],
  );
  const orderedQuestions = useMemo(
    () => [...currentQuestions].sort((a, b) => a.display_order - b.display_order),
    [currentQuestions],
  );

  const activeStatus = submitResult?.status ?? currentAttempt?.status ?? 'in_progress';
  const isSubmitted = activeStatus === 'submitted' || Boolean(submitResult);
  const isExpired = activeStatus === 'expired';
  const isTerminated = activeStatus === 'terminated';
  const isStatusLocked = isSubmitted || isExpired || isTerminated;
  const isLocked =
    isStatusLocked ||
    Boolean(currentAttempt?.require_fullscreen && fullscreenAvailable && !fullscreenActive);

  const reportIntegrityEvent = useCallback(
    async (eventType: IntegrityEventType) => {
      if (!attemptId || !sessionToken || isStatusLocked) return;
      try {
        const result = await recordParticipantIntegrityEvent(
          attemptId,
          { event_id: createIntegrityEventId(), event_type: eventType },
          sessionToken,
        );
        const actionMessage =
          result.action_applied === 'terminate'
            ? 'Attempt dihentikan karena batas pelanggaran tercapai.'
            : result.action_applied === 'flag'
              ? 'Attempt ditandai untuk ditinjau admin.'
              : result.action_applied === 'warn'
                ? 'Peringatan: batas pelanggaran tercapai.'
                : `Pelanggaran dicatat (${result.violation_count}/${result.max_violations}).`;
        setIntegrityMessage(actionMessage);

        if (result.attempt_status !== 'in_progress' && currentAttempt) {
          setAttemptInfo({ ...currentAttempt, status: result.attempt_status });
          syncPersistedAttemptStatus(
            attemptId,
            result.attempt_status,
            currentAttempt,
            currentQuestions,
          );
        }
      } catch (error: unknown) {
        setErrorMsg(
          `Gagal merekam peristiwa integritas: ${getParticipantErrorMessage(error, 'Silakan coba lagi.')}`,
        );
      }
    },
    [attemptId, currentAttempt, currentQuestions, isStatusLocked, sessionToken],
  );

  useEffect(() => {
    if (orderedQuestions.length === 0) return;
    setActiveQuestionId((prev) => {
      if (prev && orderedQuestions.some((q) => q.question_id === prev)) return prev;
      return orderedQuestions[0].question_id;
    });
  }, [orderedQuestions]);

  useEffect(() => {
    const onVisibilityChange = () => {
      setPageVisible(document.visibilityState === 'visible');
      if (document.visibilityState === 'hidden') {
        void reportIntegrityEvent('tab_hidden');
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [reportIntegrityEvent]);

  useEffect(() => {
    if (!currentAttempt?.require_fullscreen || !fullscreenAvailable) return;
    hasEnteredFullscreen.current = Boolean(document.fullscreenElement);
    setFullscreenActive(hasEnteredFullscreen.current);
    const onFullscreenChange = () => {
      if (document.fullscreenElement) {
        hasEnteredFullscreen.current = true;
        setFullscreenActive(true);
      } else if (hasEnteredFullscreen.current) {
        hasEnteredFullscreen.current = false;
        setFullscreenActive(false);
        void reportIntegrityEvent('fullscreen_exit');
      } else {
        setFullscreenActive(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [currentAttempt?.require_fullscreen, fullscreenAvailable, reportIntegrityEvent]);

  useEffect(() => {
    if (!currentAttempt?.disable_copy_paste || isStatusLocked) return;
    const preventClipboardAction = (eventType: IntegrityEventType) => (event: ClipboardEvent) => {
      event.preventDefault();
      void reportIntegrityEvent(eventType);
    };
    const onCopy = preventClipboardAction('copy_blocked');
    const onCut = preventClipboardAction('cut_blocked');
    const onPaste = preventClipboardAction('paste_blocked');
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('cut', onCut, true);
    document.addEventListener('paste', onPaste, true);
    return () => {
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('cut', onCut, true);
      document.removeEventListener('paste', onPaste, true);
    };
  }, [currentAttempt?.disable_copy_paste, isStatusLocked, reportIntegrityEvent]);

  useEffect(() => {
    if (!attemptId || isLocked || !pageVisible || !activeQuestionId) return;
    const timer = window.setInterval(() => {
      setQuestionElapsedSeconds((prev) => {
        const next = {
          ...prev,
          [activeQuestionId]: (prev[activeQuestionId] ?? 0) + 1,
        };
        saveWorkspaceMeta(attemptId, {
          selectedAnswers,
          essayAnswers,
          submitResult,
          questionElapsedSeconds: next,
        });
        return next;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [attemptId, isLocked, pageVisible, activeQuestionId, selectedAnswers, essayAnswers, submitResult]);

  if (!attemptId || !sessionData || !currentAttempt) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center px-4">
        <section className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-950">Session not found</h1>
          <p className="mt-1 text-sm text-slate-500">
            Data attempt tidak tersedia atau halaman dimuat ulang tanpa kredensial sesi aktif.
          </p>
          <Link
            to="/enter"
            className="mt-5 inline-flex h-9 items-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
          >
            Kembali ke halaman masuk
          </Link>
        </section>
      </div>
    );
  }

  const activeAttempt = currentAttempt;
  const durationMinutes = Math.max(1, Math.round(activeAttempt.duration_seconds / 60));

  async function handleSelectOption(questionId: string, optionId: string) {
    if (!attemptId || isLocked) return;
    setActiveQuestionId(questionId);
    setErrorMsg(null);
    setSaveFeedback(null);

    const previousOptionId = selectedAnswers[questionId];
    const spentToSend = Math.max(0, Math.floor(questionElapsedSeconds[questionId] ?? 0));
    const nextAnswers = { ...selectedAnswers, [questionId]: optionId };
    const nextElapsed = { ...questionElapsedSeconds, [questionId]: 0 };

    setSelectedAnswers(nextAnswers);
    setQuestionElapsedSeconds(nextElapsed);
    setSavingQuestionId(questionId);

    try {
      await saveParticipantAnswer(
        attemptId,
        {
          question_id: questionId,
          selected_option_id: optionId,
          session_token: sessionToken,
          time_spent_seconds: spentToSend,
        },
        sessionToken,
      );
      saveWorkspaceMeta(attemptId, {
        selectedAnswers: nextAnswers,
        essayAnswers,
        submitResult,
        questionElapsedSeconds: nextElapsed,
      });
      setSaveFeedback('Jawaban berhasil tersimpan ke server.');
    } catch (err: unknown) {
      if (previousOptionId) {
        setSelectedAnswers((prev) => ({ ...prev, [questionId]: previousOptionId }));
      } else {
        setSelectedAnswers((prev) => {
          const next = { ...prev };
          delete next[questionId];
          return next;
        });
      }
      setQuestionElapsedSeconds((prev) => ({
        ...prev,
        [questionId]: (prev[questionId] ?? 0) + spentToSend,
      }));
      setErrorMsg(getParticipantErrorMessage(err, 'Gagal menyimpan jawaban.'));
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function saveEssayAnswer(questionId: string, answerText: string) {
    if (!attemptId || isLocked || savingQuestionId === questionId) return;
    setActiveQuestionId(questionId);
    setErrorMsg(null);
    setSaveFeedback(null);
    try {
      await saveParticipantAnswer(
        attemptId,
        {
          question_id: questionId,
          selected_option_id: null,
          answer_text: answerText,
          session_token: sessionToken,
          time_spent_seconds: 0,
        },
        sessionToken,
      );
      saveWorkspaceMeta(attemptId, {
        selectedAnswers,
        essayAnswers,
        submitResult,
        questionElapsedSeconds,
      });
      setSaveFeedback('Jawaban berhasil tersimpan ke server.');
    } catch (error: unknown) {
      setErrorMsg(getParticipantErrorMessage(error, 'Gagal menyimpan jawaban Essay.'));
    }
  }

  async function handleSubmitAttempt() {
    if (!attemptId || isLocked || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);

    let latestElapsed = questionElapsedSeconds;
    try {
      for (const question of orderedQuestions) {
        if (question.question_type !== 'essay') continue;
        const remainingSec = Math.max(0, Math.floor(latestElapsed[question.question_id] ?? 0));
        await saveParticipantAnswer(
          attemptId,
          {
            question_id: question.question_id,
            selected_option_id: null,
            answer_text: essayAnswers[question.question_id] ?? '',
            session_token: sessionToken,
            time_spent_seconds: remainingSec,
          },
          sessionToken,
        );
        latestElapsed = { ...latestElapsed, [question.question_id]: 0 };
      }
      setQuestionElapsedSeconds(latestElapsed);
    } catch (error: unknown) {
      setErrorMsg(getParticipantErrorMessage(error, 'Gagal menyimpan jawaban Essay sebelum submit.'));
      setSubmitting(false);
      return;
    }

    if (activeQuestionId && selectedAnswers[activeQuestionId]) {
      const remainingSec = Math.max(0, Math.floor(questionElapsedSeconds[activeQuestionId] ?? 0));
      if (remainingSec > 0) {
        try {
          await saveParticipantAnswer(
            attemptId,
            {
              question_id: activeQuestionId,
              selected_option_id: selectedAnswers[activeQuestionId],
              session_token: sessionToken,
              time_spent_seconds: remainingSec,
            },
            sessionToken,
          );
          latestElapsed = { ...questionElapsedSeconds, [activeQuestionId]: 0 };
          setQuestionElapsedSeconds(latestElapsed);
        } catch (error: unknown) {
          setErrorMsg(
            `Gagal mencatat durasi terakhir: ${getParticipantErrorMessage(error, 'durasi mungkin tidak tercatat.')}`,
          );
        }
      }
    }

    try {
      const res = await submitParticipantAttempt(attemptId, sessionToken);
      setSubmitResult(res);
      syncPersistedAttemptStatus(
        attemptId,
        res.status,
        activeAttempt,
        currentQuestions,
      );
      saveWorkspaceMeta(attemptId, {
        selectedAnswers,
        essayAnswers,
        submitResult: res,
        questionElapsedSeconds: latestElapsed,
      });
    } catch (err: unknown) {
      setErrorMsg(getParticipantErrorMessage(err, 'Gagal men-submit attempt.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEnterFullscreen() {
    if (!fullscreenSupported) return;
    try {
      await document.documentElement.requestFullscreen();
      hasEnteredFullscreen.current = true;
      setFullscreenActive(true);
    } catch (error: unknown) {
      setFullscreenUnavailable(true);
      setErrorMsg(
        `Fullscreen tidak dapat diaktifkan: ${getParticipantErrorMessage(error, 'Browser menolak permintaan fullscreen.')}`,
      );
    }
  }

  const answeredCount =
    Object.keys(selectedAnswers).length +
    Object.values(essayAnswers).filter((answer) => answer.trim().length > 0).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="participant-sticky-header sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-slate-950">
                {currentAttempt.assessment_title}
              </h1>
              <span
                className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium ${
                  isSubmitted
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : isExpired
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                {activeStatus}
              </span>
              {sessionData.resumed && !isLocked && (
                <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  Resumed
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Attempt ID: <span className="break-all font-mono text-slate-700">{currentAttempt.id}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-slate-500">Answered: </span>
              <span className="font-medium text-slate-900">
                {answeredCount}/{orderedQuestions.length}
              </span>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-slate-500">Duration: </span>
              <span className="font-medium text-slate-900">{durationMinutes} min</span>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-slate-500">Deadline (WIB): </span>
              <span className="font-medium text-slate-900">
                {formatWibDateTime(currentAttempt.deadline)}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="participant-workspace-main mx-auto max-w-4xl px-4 py-6 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
          <span>
            Questions in snapshot:{' '}
            <strong className="font-medium text-slate-900">{orderedQuestions.length}</strong>
          </span>
          <span>
            Browser session:{' '}
            <strong className={sessionToken ? 'font-medium text-emerald-700' : 'font-medium text-amber-800'}>
              {sessionPersistenceWarning ? 'Current page only' : sessionToken ? 'Saved in sessionStorage' : 'Not found'}
            </strong>
          </span>
        </div>

        {state?.sessionPersistenceWarning && (
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {state.sessionPersistenceWarning}
          </div>
        )}

        {isExpired && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            Waktu pengerjaan (deadline) attempt telah berakhir. Jawaban dan submit telah dikunci.
          </div>
        )}

        {isTerminated && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Attempt dihentikan karena kebijakan integritas. Jawaban dan submit telah dikunci.
          </div>
        )}

        {currentAttempt.require_fullscreen && !isStatusLocked && !fullscreenAvailable && (
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Fullscreen tidak tersedia pada browser ini. Anda tetap dapat mengerjakan assessment; pencatatan perubahan tab tetap aktif.
          </div>
        )}

        {currentAttempt.require_fullscreen && !isStatusLocked && fullscreenAvailable && !fullscreenActive && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span>Assessment ini mengharuskan fullscreen.</span>
            <button
              type="button"
              onClick={handleEnterFullscreen}
              className="h-9 rounded-md bg-slate-900 px-3 text-sm font-medium text-white hover:bg-slate-800"
            >
              Aktifkan fullscreen
            </button>
          </div>
        )}

        {integrityMessage && (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {integrityMessage}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {errorMsg}
          </div>
        )}

        {saveFeedback && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {saveFeedback}
          </div>
        )}

        {submitResult && (
          <section className="rounded-lg border border-emerald-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-950">Attempt submitted</h2>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                {submitResult.status}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Submitted at (WIB):{' '}
              <span className="font-medium text-slate-700">
                {formatWibDateTime(submitResult.submitted_at)}
              </span>
            </p>
            {submitResult.grading_status === 'pending' ? (
              <p role="status" className="text-sm text-amber-800">
                Jawaban sudah dikirim dan sedang menunggu penilaian manual Admin. Nilai akhir akan tersedia setelah semua soal Essay dinilai.
              </p>
            ) : submitResult.show_results_to_participant ? (
              <div className="grid grid-cols-2 gap-3 pt-1 text-sm sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Score</div>
                  <div className="mt-1 font-semibold text-slate-950">
                    {submitResult.total_score ?? 0} / {submitResult.max_possible_score ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Percentage</div>
                  <div className="mt-1 font-semibold text-slate-950">
                    {submitResult.percentage ?? 0}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Correct / Wrong / Blank</div>
                  <div className="mt-1 font-semibold text-slate-950">
                    {submitResult.correct_count ?? 0} / {submitResult.incorrect_count ?? 0} /{' '}
                    {submitResult.unanswered_count ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Result</div>
                  <div className="mt-1 font-semibold text-emerald-700">
                    {submitResult.passed ? 'Passed' : 'Not passed'}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-600">
                Jawaban Anda sudah tersimpan. Hasil penilaian tidak ditampilkan kepada peserta.
              </p>
            )}
          </section>
        )}

        <section aria-label="Daftar Soal" className="space-y-4">
          {orderedQuestions.map((question, index) => {
            const pickedOptionId = selectedAnswers[question.question_id];
            const isSavingThis = savingQuestionId === question.question_id;
            const isEssay = question.question_type === 'essay';

            return (
              <article
                key={question.question_id}
                onMouseEnter={() => setActiveQuestionId(question.question_id)}
                onClick={() => setActiveQuestionId(question.question_id)}
                className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700">
                    Question {index + 1} of {orderedQuestions.length}
                  </span>
                  <span className="text-slate-500">
                    {isSavingThis ? 'Saving...' : `${question.points} pts`}
                  </span>
                </div>

                <p className="mt-3 break-words text-sm font-medium leading-relaxed text-slate-950 sm:text-base">
                  {question.question_text}
                </p>

                {isEssay ? (
                  <textarea
                    aria-label={`Essay answer ${index + 1}`}
                    rows={6}
                    maxLength={50000}
                    disabled={isLocked || isSavingThis}
                    value={essayAnswers[question.question_id] ?? ''}
                    onChange={(event) => {
                      const nextAnswers = { ...essayAnswers, [question.question_id]: event.target.value };
                      setEssayAnswers(nextAnswers);
                      saveWorkspaceMeta(attemptId, {
                        selectedAnswers,
                        essayAnswers: nextAnswers,
                        submitResult,
                        questionElapsedSeconds,
                      });
                    }}
                    onBlur={(event) => void saveEssayAnswer(question.question_id, event.currentTarget.value)}
                    placeholder="Tulis jawaban Anda..."
                    className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
                  />
                ) : (
                  <div className="mt-4 space-y-2">
                    {question.options.map((opt: SnapshotOption, optIdx: number) => {
                      const isSelected = pickedOptionId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isLocked || isSavingThis}
                          onClick={() => handleSelectOption(question.question_id, opt.id)}
                          className={`flex w-full items-center gap-3 rounded-md border px-3.5 py-2.5 text-left text-sm transition ${
                            isSelected
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          } disabled:cursor-not-allowed disabled:opacity-60`}
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border text-xs font-medium ${
                              isSelected
                                ? 'border-slate-700 bg-slate-800 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-600'
                            }`}
                          >
                            {String.fromCharCode(65 + optIdx)}
                          </span>
                          <span className="min-w-0 break-words">{opt.option_text}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </section>

        {!isLocked && (
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={submitting || Boolean(savingQuestionId)}
              onClick={handleSubmitAttempt}
              className="h-10 rounded-md bg-slate-900 px-5 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit assessment'}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}