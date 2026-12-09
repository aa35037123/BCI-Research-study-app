import questions from '../shared/survey.json';

export type SurveyKey = 'focus' | 'comfort' | 'imagery_clarity' | 'instruction_clarity' | 'mental_effort' | 'fatigue' | 'confidence' | 'ease_of_use';
export const SURVEY_QUESTIONS = questions as { key: SurveyKey; title: string; low: string; high: string }[];
