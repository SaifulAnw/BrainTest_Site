export interface SnapshotOption {
  id: string;
  option_text: string;
}

export interface SnapshotQuestion {
  question_id: string;
  display_order: number;
  question_text: string;
  question_type: 'multiple_choice' | 'essay';
  points: number;
  options: SnapshotOption[];
}

export interface ParticipantAttemptInfo {
  id: string;
  assessment_id: string;
  assessment_title: string;
  status: string;
  grading_status: 'not_started' | 'pending' | 'complete';
  started_at: string | null;
  deadline: string | null;
  duration_seconds: number;
  show_results_to_participant: boolean;
  require_fullscreen: boolean;
  disable_copy_paste: boolean;
  max_violations: number;
  violation_action: 'warn' | 'flag' | 'terminate';
}

export type IntegrityEventType =
  | 'fullscreen_exit'
  | 'tab_hidden'
  | 'focus_lost'
  | 'copy_blocked'
  | 'cut_blocked'
  | 'paste_blocked';

export interface IntegrityEventResponse {
  event_id: string;
  violation_count: number;
  max_violations: number;
  integrity_review_status: string;
  attempt_status: string;
  action_applied: 'none' | 'warn' | 'flag' | 'terminate';
  duplicate: boolean;
}

export interface ParticipantStartRequest {
  access_token: string;
  full_name: string;
  email?: string | null;
  participant_code?: string | null;
  session_token?: string | null;
}

export interface ParticipantStartResponse {
  session_token: string | null;
  resumed: boolean;
  attempt: ParticipantAttemptInfo;
  questions: SnapshotQuestion[];
}

export interface SaveAnswerRequest {
  question_id: string;
  selected_option_id?: string | null;
  answer_text?: string | null;
  session_token?: string | null;
  time_spent_seconds?: number;
}

export interface SavedAnswerResponse {
  question_id: string;
  selected_option_id: string | null;
  answer_text: string | null;
  responded_at: string | null;
}

export interface SubmitAttemptResponse {
  attempt_id: string;
  status: string;
  submission_type: 'manual' | 'timeout';
  grading_status: 'not_started' | 'pending' | 'complete';
  submitted_at: string;
  total_score: number | null;
  max_possible_score: number | null;
  percentage: number | null;
  correct_count: number | null;
  incorrect_count: number | null;
  unanswered_count: number | null;
  passed: boolean | null;
  show_results_to_participant: boolean;
}

export interface SavedAnswerItem {
  question_id: string;
  selected_option_id: string | null;
  answer_text: string | null;
  responded_at: string | null;
}

export interface AttemptStateResponse {
  attempt: ParticipantAttemptInfo;
  questions: SnapshotQuestion[];
  saved_answers: SavedAnswerItem[];
  submission: SubmitAttemptResponse | null;
}

export interface IntegrityEventRequest {
  event_id: string;
  event_type: IntegrityEventType;
}