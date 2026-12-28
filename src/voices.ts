export type Gender = 'f' | 'm';
export type Trait = 'service' | 'calm' | 'narrator' | 'energetic' | 'young' | 'mature';

export interface Voice {
  id: string;
  label: string;
  gender: Gender;
  desc: string;
  traits: Trait[];
}

/** The 30 prebuilt Gemini voices. Descriptions from Google's list, translated; traits are our own grouping. */
export const GEMINI_VOICES: Voice[] = [
  { id: 'Sulafat', label: 'Sulafat', gender: 'f', desc: 'חמה', traits: ['service', 'calm'] },
  { id: 'Achird', label: 'Achird', gender: 'm', desc: 'ידידותי', traits: ['service'] },
  { id: 'Vindemiatrix', label: 'Vindemiatrix', gender: 'f', desc: 'עדינה', traits: ['calm', 'service'] },
  { id: 'Kore', label: 'Kore', gender: 'f', desc: 'יציבה', traits: ['service', 'narrator'] },
  { id: 'Callirrhoe', label: 'Callirrhoe', gender: 'f', desc: 'נינוחה', traits: ['calm', 'service'] },
  { id: 'Umbriel', label: 'Umbriel', gender: 'm', desc: 'נינוח', traits: ['calm', 'service'] },
  { id: 'Zubenelgenubi', label: 'Zubenelgenubi', gender: 'm', desc: 'יומיומי', traits: ['service', 'young'] },
  { id: 'Despina', label: 'Despina', gender: 'f', desc: 'חלקה', traits: ['calm'] },
  { id: 'Algieba', label: 'Algieba', gender: 'm', desc: 'חלק', traits: ['calm', 'narrator'] },
  { id: 'Achernar', label: 'Achernar', gender: 'f', desc: 'רכה', traits: ['calm'] },
  { id: 'Charon', label: 'Charon', gender: 'm', desc: 'מסביר', traits: ['narrator', 'mature'] },
  { id: 'Rasalgethi', label: 'Rasalgethi', gender: 'm', desc: 'מסביר', traits: ['narrator'] },
  { id: 'Sadaltager', label: 'Sadaltager', gender: 'm', desc: 'בקיא', traits: ['narrator', 'mature'] },
  { id: 'Gacrux', label: 'Gacrux', gender: 'f', desc: 'בוגרת', traits: ['mature', 'narrator'] },
  { id: 'Schedar', label: 'Schedar', gender: 'm', desc: 'אחיד', traits: ['narrator'] },
  { id: 'Iapetus', label: 'Iapetus', gender: 'm', desc: 'ברור', traits: ['narrator', 'service'] },
  { id: 'Erinome', label: 'Erinome', gender: 'f', desc: 'ברורה', traits: ['service', 'narrator'] },
  { id: 'Orus', label: 'Orus', gender: 'm', desc: 'יציב', traits: ['narrator', 'mature'] },
  { id: 'Alnilam', label: 'Alnilam', gender: 'm', desc: 'יציב', traits: ['narrator'] },
  { id: 'Pulcherrima', label: 'Pulcherrima', gender: 'f', desc: 'נחושה', traits: ['energetic'] },
  { id: 'Zephyr', label: 'Zephyr', gender: 'f', desc: 'בהירה', traits: ['energetic', 'young'] },
  { id: 'Autonoe', label: 'Autonoe', gender: 'f', desc: 'בהירה', traits: ['energetic'] },
  { id: 'Leda', label: 'Leda', gender: 'f', desc: 'צעירה', traits: ['young', 'energetic'] },
  { id: 'Laomedeia', label: 'Laomedeia', gender: 'f', desc: 'עליזה', traits: ['energetic', 'young'] },
  { id: 'Aoede', label: 'Aoede', gender: 'f', desc: 'קלילה', traits: ['young', 'calm'] },
  { id: 'Puck', label: 'Puck', gender: 'm', desc: 'עליז', traits: ['energetic', 'young'] },
  { id: 'Fenrir', label: 'Fenrir', gender: 'm', desc: 'נלהב', traits: ['energetic'] },
  { id: 'Sadachbia', label: 'Sadachbia', gender: 'm', desc: 'תוסס', traits: ['energetic', 'young'] },
  { id: 'Enceladus', label: 'Enceladus', gender: 'm', desc: 'רך ונושם', traits: ['calm'] },
  { id: 'Algenib', label: 'Algenib', gender: 'm', desc: 'מחוספס', traits: ['mature'] },
];

export const TRAIT_LABEL: Record<Trait, string> = {
  service: 'שירותי',
  calm: 'רגוע',
  narrator: 'קריין',
  energetic: 'אנרגטי',
  young: 'צעיר',
  mature: 'בוגר',
};

export const GENDER_LABEL: Record<Gender, string> = { f: 'נקבה', m: 'זכר' };
