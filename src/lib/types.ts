// Tipos do modelo de partitura do MVCriaPartitura.

export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export type Clef = 'treble' | 'treble8' | 'bass' | 'alto' | 'tenor' | 'percussion';

/** Altura escrita: letra, oitava e alteração (-2..2). */
export interface Pitch {
  step: Step;
  oct: number;
  alter: number;
}

/** Quiáltera: n notas no tempo de "of" (tercina = 3 no tempo de 2). */
export interface Tuplet {
  n: number;
  of: number;
  id: string;
}

export interface Grace {
  notes: Pitch[];
  slash?: boolean;
}

/** Nota, acorde ou pausa. Durações em ticks (semínima = 480). */
export interface NoteEvent {
  /** pausa escrita pelo usuário: não é juntada numa pausa de compasso (como no MuseScore) */
  keep?: boolean;
  rest: boolean;
  /** Figura base em ticks (1920 = semibreve); numa pausa de compasso, o tamanho do compasso. */
  dur: number;
  dots: number;
  notes: Pitch[];
  /** Pausa de compasso inteiro. */
  mr?: boolean;
  tup?: Tuplet;
  tie?: boolean;
  art?: string[];
  dyn?: string;
  lyric?: string;
  harm?: string;
  text?: string;
  fing?: string;
  trem?: number;
  arp?: boolean;
  grace?: Grace[];
}

export type Measure = NoteEvent[];

export interface Staff {
  clef: Clef;
  /** Voz 1. */
  measures: Measure[];
  /** Vozes 2–4 (índices 1..3); compasso vazio = voz ausente. */
  voices?: Record<number, Measure[]>;
  /** Mudanças de clave por compasso. */
  clefCh?: Record<number, Clef>;
}

/** Algo com compassos onde se pode escrever (uma pauta ou uma voz). */
export interface Track {
  measures: Measure[];
  extra?: boolean;
  ghost?: boolean;
}

export interface Part {
  id: string;
  inst: string;
  name: string;
  abbr: string;
  program: number;
  sound: string;
  transpose: number;
  staves: Staff[];
  /** Mostrar tablatura ligada à pauta. */
  tab?: boolean;
}

export interface Pos {
  m: number;
  t: number;
}

export type SpannerType = 'slur' | 'cresc' | 'dim' | '8va' | '8vb' | 'ped';

export interface Spanner {
  id: string;
  type: SpannerType;
  /** Índice global da pauta. */
  g: number;
  v?: number;
  a: Pos;
  b: Pos;
}

/** Propriedades de um compasso: repetições, casas, saltos, tom, andamento, textos. */
export interface MeasureProps {
  repStart?: boolean;
  repEnd?: boolean;
  repTimes?: number;
  volta?: string;
  voltaNew?: boolean;
  jump?: string;
  marker?: 'segno' | 'coda';
  reh?: string;
  bpm?: number;
  tempoText?: string;
  key?: number;
  bar?: 'double' | 'final';
  brk?: boolean;
  /** Mudança de fórmula de compasso a partir deste compasso. */
  time?: [number, number];
  /** Tamanho real do compasso em ticks (anacruse / compasso irregular). */
  len?: number;
}

export interface Score {
  app: string;
  version: number;
  id: string;
  title: string;
  subtitle: string;
  composer: string;
  lyricist: string;
  tempo: number;
  timeNum: number;
  timeDen: number;
  /** Tom real (armadura de concerto), em quintas: -7..7. */
  keyFifths: number;
  initialMeasures?: number;
  parts: Part[];
  mp: MeasureProps[];
  spanners: Spanner[];
  hideTempo?: boolean;
  /** Só em arquivos de backup. */
  backup?: boolean;
  scores?: Score[];
  importNote?: string;
}

export interface Instrument {
  id: string;
  family: string;
  name: string;
  abbr: string;
  clefs: Clef[];
  transpose: number;
  program: number;
  sound: string;
  /** Afinação (MIDI real, da corda mais grave para a mais aguda) para a tablatura. */
  tuning?: number[];
}

export type TemplatePart = string | [string, string, string];

export interface Template {
  id: string;
  name: string;
  parts: TemplatePart[];
  /** Mostrar tablatura nos instrumentos de corda dedilhada. */
  tab?: boolean;
}

export interface NewScoreOptions {
  title?: string;
  subtitle?: string;
  composer?: string;
  lyricist?: string;
  tempo?: number;
  timeNum?: number;
  timeDen?: number;
  keyFifths?: number;
  measures?: number;
  /** anacruse em ticks (0 = sem) */
  pickup?: number;
  parts: TemplatePart[];
  tab?: boolean;
}
