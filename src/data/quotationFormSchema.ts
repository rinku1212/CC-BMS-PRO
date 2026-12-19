import type { FormSection } from '../types';

export const DEFAULT_FORM_SECTIONS: FormSection[] = Array.from({ length: 9 }, (_, sIdx) => ({
  id: `section_${sIdx + 1}`,
  titleEn: `Section ${sIdx + 1}`,
  titleBn: `সেকশন ${sIdx + 1}`,
  questions: Array.from({ length: 9 }, (_, qIdx) => ({
    id: `q_${sIdx + 1}_${qIdx + 1}`,
    type: 'text' as const,
    labelEn: `Question ${qIdx + 1}`,
    labelBn: `প্রশ্ন ${qIdx + 1}`,
  })),
}));
