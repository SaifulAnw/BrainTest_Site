import { apiClient } from './api';
import type {
  ParticipantStartRequest,
  ParticipantStartResponse,
  IntegrityEventRequest,
  IntegrityEventResponse,
  SaveAnswerRequest,
  SavedAnswerResponse,
  SubmitAttemptResponse,
  AttemptStateResponse
} from '../types/participant';

export async function recordParticipantIntegrityEvent(
  attemptId: string,
  payload: IntegrityEventRequest,
  sessionToken?: string | null,
): Promise<IntegrityEventResponse> {
  const headers = sessionToken
    ? { 'X-Participant-Session': sessionToken }
    : undefined;
  const response = await apiClient.post<IntegrityEventResponse>(
    `/participant/attempts/${attemptId}/integrity-events`,
    payload,
    { headers },
  );
  return response.data;
}

export async function startParticipantSession(
  payload: ParticipantStartRequest,
  sessionToken?: string | null,
): Promise<ParticipantStartResponse> {
  const headers = sessionToken
    ? { 'X-Participant-Session': sessionToken }
    : undefined;
  const response = await apiClient.post<ParticipantStartResponse>(
    '/participant/sessions/start',
    payload,
    { headers },
  );
  return response.data;
}

export async function saveParticipantAnswer(
  attemptId: string,
  payload: SaveAnswerRequest,
  sessionToken?: string | null,
): Promise<SavedAnswerResponse> {
  const headers = sessionToken
    ? { 'X-Participant-Session': sessionToken }
    : undefined;
  const response = await apiClient.put<SavedAnswerResponse>(
    `/participant/attempts/${attemptId}/answers`,
    payload,
    { headers },
  );
  return response.data;
}

export async function submitParticipantAttempt(
  attemptId: string,
  sessionToken?: string | null,
): Promise<SubmitAttemptResponse> {
  const headers = sessionToken
    ? { 'X-Participant-Session': sessionToken }
    : undefined;
  const response = await apiClient.post<SubmitAttemptResponse>(
    `/participant/attempts/${attemptId}/submit`,
    sessionToken ? { session_token: sessionToken } : {},
    { headers },
  );
  return response.data;
}

export async function getParticipantAttemptState(
  attemptId: string,
  sessionToken?: string | null,
): Promise<AttemptStateResponse> {
  const headers = sessionToken
    ? { 'X-Participant-Session': sessionToken }
    : undefined;
  const response = await apiClient.get<AttemptStateResponse>(
    `/participant/attempts/${attemptId}/state`,
    { headers },
  );
  return response.data;
}