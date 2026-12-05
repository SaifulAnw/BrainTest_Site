import type { ParticipantAttemptInfo, SnapshotQuestion } from '../types/participant';

export interface PersistedAttemptSession {
  token: string;
  attempt: ParticipantAttemptInfo;
  questions: SnapshotQuestion[];
}

const sessionKey = (attemptId: string) => `braintest_m4_session:${attemptId}`;
const payloadKey = (attemptId: string) => `braintest_m4_session_payload:${attemptId}`;
const workspaceKey = (attemptId: string) => `braintest_m4_workspace:${attemptId}`;

export function getAttemptSessionToken(attemptId: string): string | null {
  try {
    return sessionStorage.getItem(sessionKey(attemptId));
  } catch {
    return null;
  }
}

export function saveAttemptSession(
  attemptId: string,
  token: string,
  attempt: ParticipantAttemptInfo,
  questions: SnapshotQuestion[],
): void {
  try {
    const data: PersistedAttemptSession = { token, attempt, questions };
    sessionStorage.setItem(sessionKey(attemptId), token);
    sessionStorage.setItem(payloadKey(attemptId), JSON.stringify(data));
  } catch (error) {
    try {
      sessionStorage.removeItem(sessionKey(attemptId));
      sessionStorage.removeItem(payloadKey(attemptId));
    } catch {
      // Storage may reject cleanup for the same reason the save failed.
    }
    const detail = error instanceof Error ? ` ${error.message}` : '';
    throw new Error(`This browser could not save the participant session.${detail}`);
  }
}

export function loadPersistedAttemptSession(attemptId: string): PersistedAttemptSession | null {
  try {
    const token = getAttemptSessionToken(attemptId);
    if (!token) return null;
    const raw = sessionStorage.getItem(payloadKey(attemptId));
    if (!raw) return null;
    return JSON.parse(raw) as PersistedAttemptSession;
  } catch {
    return null;
  }
}

export function clearAttemptSession(attemptId: string): void {
  try {
    sessionStorage.removeItem(sessionKey(attemptId));
    sessionStorage.removeItem(payloadKey(attemptId));
    sessionStorage.removeItem(workspaceKey(attemptId));
  } catch {
    // Expired sessions must still be redirected if browser storage is unavailable.
  }
}