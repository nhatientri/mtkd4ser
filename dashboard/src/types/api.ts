/** The four classes, in the model's order (backend/app/schemas.py EmotionLabel). */
export const EMOTIONS = ["anger", "happiness", "neutral", "sadness"] as const;
export type EmotionLabel = (typeof EMOTIONS)[number];
export const ROLES = ["agent", "qa", "admin"] as const;
export type UserRole = (typeof ROLES)[number];
export type EventState = "emotion" | "uncertain" | "no-speech" | "skipped";
export type SessionSource = "chrome_extension" | "cli";
export type LanguageCode = "en" | "fr" | "unknown";
export type SpeakerRole = "customer" | "agent";
export type TranscriptEmotionState = "emotion" | "uncertain";
export type TranscriptEmotionNote = "agent_channel" | "non_ser_locale" | "no_speech_window";
export type ReviewStatus = "reviewed" | "escalated";
export type SessionStatus = "active" | "completed";

/** How internal values are shown to people. */
export const SOURCE_LABEL: Record<SessionSource, string> = { chrome_extension: "Chrome Extension", cli: "CLI" };
export const LANGUAGE_LABEL: Record<LanguageCode, string> = { en: "English (EN)", fr: "French (FR)", unknown: "Unknown" };
export const STATUS_LABEL: Record<SessionStatus, string> = { active: "Live", completed: "Completed" };
export const STATE_LABEL: Record<EventState, string> = {
  emotion: "Emotion",
  uncertain: "Uncertain",
  "no-speech": "No speech",
  skipped: "Skipped (model busy or failed)",
};

export interface UserOut {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: UserOut;
}

export interface UserCreate {
  email: string;
  full_name: string;
  password: string;
  role: UserRole;
}

export interface UserUpdate {
  full_name?: string;
  role?: UserRole;
  is_active?: boolean;
  password?: string; // admin reset of a forgotten password
}

export interface EmotionEventOut {
  id: number;
  start_s: number;
  end_s: number;
  state: EventState;
  emotion: EmotionLabel | null;
  confidence: number | null;
  prob_anger: number | null;
  prob_happiness: number | null;
  prob_neutral: number | null;
  prob_sadness: number | null;
  created_at: string;
}

export interface QAReviewCreate {
  score: number;
  status: ReviewStatus;
  notes: string;
}

export interface QAReviewOut {
  id: string;
  session_id: string;
  reviewer_id: string;
  reviewer_name: string | null;
  score: number;
  status: ReviewStatus;
  notes: string;
  created_at: string;
}

export interface AlertOut {
  id: string;
  session_id: string;
  rule_id: string | null;
  agent_id: string;
  agent_name: string | null;
  session_title: string | null;
  emotion: EmotionLabel;
  confidence: number;
  window_start_s: number;
  window_end_s: number;
  acknowledged: boolean;
  acknowledged_by: string | null;
  acknowledged_by_name: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface SessionSummaryOut {
  id: string;
  agent_id: string;
  agent_name: string | null;
  source: SessionSource;
  title: string;
  language: LanguageCode;
  status: SessionStatus;
  started_at: string;
  ended_at: string | null;
  duration_s: number;
  speech_s: number;
  overall_emotion: EmotionLabel | null;
  anger_share: number;
  happiness_share: number;
  neutral_share: number;
  sadness_share: number;
  flagged: boolean;
  event_count: number;
  transcript_count: number;
  latest_review_score: number | null;
  latest_review_status: ReviewStatus | null;
}

export interface TranscriptTurnOut {
  id: number;
  client_turn_id: string;
  speaker: SpeakerRole;
  locale: string;
  text: string;
  start_ms: number;
  end_ms: number;
  is_final: boolean;
  created_at: string;
  emotion: EmotionLabel | null;
  emotion_confidence: number | null;
  emotion_state: TranscriptEmotionState | null;
  emotion_note: TranscriptEmotionNote | null;
}

export interface TranscriptListOut {
  session_id: string;
  total: number;
  limit: number;
  offset: number;
  turns: TranscriptTurnOut[];
}

export interface SessionDetailOut extends SessionSummaryOut {
  events: EmotionEventOut[];
  reviews: QAReviewOut[];
  alerts: AlertOut[];
}

export interface AlertRuleOut {
  id: string;
  name: string;
  emotion: EmotionLabel;
  min_confidence: number;
  consecutive_windows: number;
  is_active: boolean;
  updated_at: string;
}

export interface AlertRuleUpdate {
  name?: string;
  emotion?: EmotionLabel;
  min_confidence?: number;
  consecutive_windows?: number;
  is_active?: boolean;
}

export interface DailyTrendPoint {
  date: string;
  sessions: number;
  flagged: number;
  avg_anger_share: number | null;
  avg_happiness_share: number | null;
}

export interface AgentStat {
  agent_id: string;
  agent_name: string;
  sessions: number;
  flagged: number;
  avg_anger_share: number | null;
  avg_qa_score: number | null;
}

export interface AnalyticsOverviewOut {
  total_sessions: number;
  active_sessions: number;
  flagged_sessions: number;
  unacknowledged_alerts: number;
  avg_qa_score: number | null;
  emotion_distribution: Record<string, number>;
  by_language: Record<string, number>;
  daily_trend: DailyTrendPoint[];
  agent_stats: AgentStat[];
  report_timezone: string;
}

/** Query of GET /api/sessions: filters, then the page (`limit` rows after `offset`). */
export interface SessionQuery {
  language?: string;
  emotion?: string;
  source?: string;
  flagged?: boolean;
  limit?: number;
  offset?: number;
}

/** Query of GET /api/sessions/{id}/transcripts. */
export interface TranscriptQuery {
  speaker?: SpeakerRole | "";
  q?: string;
  limit?: number;
  offset?: number;
}

/** Query of GET /api/alerts. */
export interface AlertQuery {
  acknowledged?: boolean;
  limit?: number;
  offset?: number;
}
