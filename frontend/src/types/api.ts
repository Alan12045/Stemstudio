export interface Job { job_id: string; project_id: string; version_id: string | null; type: string; status: string; stage: string;
  attempt: number; progress: Record<string, any>; error: { code: string; message: string } | null; cancel_requested: boolean }
export interface Project { id: string; title: string; status: string; current_version_id: string | null; created_at: string;
  source: Record<string, any>; active_job: Job | null; last_job: Job | null }
export interface Stem { id: string; label: string; family: string; role: "active" | "alternate" | "residual"; quality: string;
  warnings: string[]; metrics: Record<string, number>; peaks: number[]; model_run_id: string | null; candidate_id: string | null; download_url: string }
export interface Candidate { candidate_id: string; label: string; family: string; status: string; score_type: string; score: number;
  calibrated_probability: number | null; intervals_ms: number[][]; extract_status: string; extract_note: string | null; evidence: Record<string, any> }
export interface TrackMix { gain: number; pan: number; mute: boolean; solo: boolean }
export interface Mix { master_gain: number; tracks: Record<string, TrackMix> }
export interface VersionData { id: string; mode: string; status: string; mix: Mix; mix_revision: number; model_config: Record<string, any>;
  duration_sec: number; sample_rate: number; mixture_url: string; stems: Stem[]; candidates: Candidate[]; analysis: Analysis | null }
export interface Models { device: string; capabilities: Record<string, any>; health: Record<string, any>; registry: Record<string, any> }

export interface Section { start_s: number; end_s: number; label: string; group: string }
export interface LyricLine { start_s: number; end_s: number; text: string; avg_logprob?: number; no_speech_prob?: number; low_confidence?: boolean }
export interface Chord { start_s: number; end_s: number; chord: string; confidence: number }
export interface Analysis { bpm: number | null; bpm_confidence: number | null; beats_s: number[]; key: { label: string; tonic?: string; mode?: string; correlation?: number; margin?: number; manual?: boolean } | null;
  chords: Chord[]; lyrics: LyricLine[]; meta: Record<string, any>; manual_fields: string[]; revision: number }
