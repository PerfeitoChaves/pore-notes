export const OPEN_STUDY_PDF_EVENT = 'pore-open-study-pdf';

export interface StudyPdfTarget {
  src: string;
  name: string;
}

export function dispatchOpenStudyPdf(target: StudyPdfTarget): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<StudyPdfTarget>(OPEN_STUDY_PDF_EVENT, { detail: target }));
  }
}
