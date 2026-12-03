// Catálogo de instrumentos.
import type { Instrument, Template } from './types';
// clefs: uma clave por pauta. transpose: semitons de escrito -> soando (para reprodução e MusicXML).
// program: número de programa General MIDI (1-128). sound: timbre do sintetizador interno.

export const FAMILIES: { id: string; name: string }[] = [
  { id: 'madeiras', name: 'Madeiras' },
  { id: 'metais', name: 'Metais' },
  { id: 'percussao', name: 'Percussão' },
  { id: 'teclados', name: 'Teclados' },
  { id: 'vozes', name: 'Vozes' },
  { id: 'cordas-dedilhadas', name: 'Cordas dedilhadas' },
  { id: 'cordas', name: 'Cordas (orquestra)' },
];

export const INSTRUMENTS: Instrument[] = [
  // Madeiras
  { id: 'piccolo', family: 'madeiras', name: 'Flautim', abbr: 'Fltm.', clefs: ['treble'], transpose: 12, program: 73, sound: 'flute' },
  { id: 'flute', family: 'madeiras', name: 'Flauta', abbr: 'Fl.', clefs: ['treble'], transpose: 0, program: 74, sound: 'flute' },
  { id: 'recorder', family: 'madeiras', name: 'Flauta doce', abbr: 'Fl. d.', clefs: ['treble'], transpose: 12, program: 75, sound: 'flute' },
  { id: 'oboe', family: 'madeiras', name: 'Oboé', abbr: 'Ob.', clefs: ['treble'], transpose: 0, program: 69, sound: 'dreed' },
  { id: 'clarinet', family: 'madeiras', name: 'Clarinete em Si♭', abbr: 'Cl.', clefs: ['treble'], transpose: -2, program: 72, sound: 'reed' },
  { id: 'bassoon', family: 'madeiras', name: 'Fagote', abbr: 'Fg.', clefs: ['bass'], transpose: 0, program: 71, sound: 'dreed' },
  { id: 'altosax', family: 'madeiras', name: 'Saxofone alto', abbr: 'Sax. A.', clefs: ['treble'], transpose: -9, program: 66, sound: 'reed' },
  { id: 'tenorsax', family: 'madeiras', name: 'Saxofone tenor', abbr: 'Sax. T.', clefs: ['treble'], transpose: -14, program: 67, sound: 'reed' },
  // Metais
  { id: 'horn', family: 'metais', name: 'Trompa em Fá', abbr: 'Tpa.', clefs: ['treble'], transpose: -7, program: 61, sound: 'brass' },
  { id: 'trumpet', family: 'metais', name: 'Trompete em Si♭', abbr: 'Tpt.', clefs: ['treble'], transpose: -2, program: 57, sound: 'brass' },
  { id: 'trombone', family: 'metais', name: 'Trombone', abbr: 'Tbn.', clefs: ['bass'], transpose: 0, program: 58, sound: 'brass' },
  { id: 'tuba', family: 'metais', name: 'Tuba', abbr: 'Tba.', clefs: ['bass'], transpose: 0, program: 59, sound: 'brass' },
  // Percussão
  { id: 'timpani', family: 'percussao', name: 'Tímpanos', abbr: 'Timp.', clefs: ['bass'], transpose: 0, program: 48, sound: 'timp' },
  { id: 'xylophone', family: 'percussao', name: 'Xilofone', abbr: 'Xil.', clefs: ['treble'], transpose: 12, program: 14, sound: 'mallet' },
  { id: 'glock', family: 'percussao', name: 'Glockenspiel', abbr: 'Glock.', clefs: ['treble'], transpose: 24, program: 10, sound: 'mallet' },
  { id: 'drumset', family: 'percussao', name: 'Bateria', abbr: 'Bat.', clefs: ['percussion'], transpose: 0, program: 1, sound: 'drums' },
  { id: 'vibraphone', family: 'percussao', name: 'Vibrafone', abbr: 'Vib.', clefs: ['treble'], transpose: 0, program: 12, sound: 'mallet' },
  // Teclados
  { id: 'piano', family: 'teclados', name: 'Piano', abbr: 'Pno.', clefs: ['treble', 'bass'], transpose: 0, program: 1, sound: 'piano' },
  { id: 'organ', family: 'teclados', name: 'Órgão', abbr: 'Org.', clefs: ['treble', 'bass'], transpose: 0, program: 20, sound: 'organ' },
  { id: 'epiano', family: 'teclados', name: 'Piano elétrico', abbr: 'P. el.', clefs: ['treble', 'bass'], transpose: 0, program: 5, sound: 'piano' },
  { id: 'harp', family: 'teclados', name: 'Harpa', abbr: 'Hp.', clefs: ['treble', 'bass'], transpose: 0, program: 47, sound: 'pluck' },
  // Vozes
  { id: 'soprano', family: 'vozes', name: 'Soprano', abbr: 'S.', clefs: ['treble'], transpose: 0, program: 53, sound: 'voice' },
  { id: 'alto', family: 'vozes', name: 'Contralto', abbr: 'A.', clefs: ['treble'], transpose: 0, program: 53, sound: 'voice' },
  { id: 'tenor', family: 'vozes', name: 'Tenor', abbr: 'T.', clefs: ['treble8'], transpose: -12, program: 53, sound: 'voice' },
  { id: 'bass-voice', family: 'vozes', name: 'Baixo', abbr: 'B.', clefs: ['bass'], transpose: 0, program: 53, sound: 'voice' },
  { id: 'voice', family: 'vozes', name: 'Voz', abbr: 'Vz.', clefs: ['treble'], transpose: 0, program: 53, sound: 'voice' },
  // Cordas dedilhadas
  { id: 'guitar', family: 'cordas-dedilhadas', name: 'Violão', abbr: 'Vlão.', clefs: ['treble8'], transpose: -12, program: 25, sound: 'pluck', tuning: [40, 45, 50, 55, 59, 64] },
  { id: 'eguitar', family: 'cordas-dedilhadas', name: 'Guitarra', abbr: 'Guit.', clefs: ['treble8'], transpose: -12, program: 28, sound: 'pluck', tuning: [40, 45, 50, 55, 59, 64] },
  { id: 'ebass', family: 'cordas-dedilhadas', name: 'Baixo elétrico', abbr: 'Bx.', clefs: ['bass'], transpose: -12, program: 34, sound: 'pluck', tuning: [28, 33, 38, 43] },
  { id: 'cavaquinho', family: 'cordas-dedilhadas', name: 'Cavaquinho', abbr: 'Cav.', clefs: ['treble'], transpose: 0, program: 26, sound: 'pluck', tuning: [62, 67, 71, 74] },
  { id: 'ukulele', family: 'cordas-dedilhadas', name: 'Ukulele', abbr: 'Uk.', clefs: ['treble'], transpose: 0, program: 25, sound: 'pluck', tuning: [67, 60, 64, 69] },
  // Cordas (orquestra)
  { id: 'violin', family: 'cordas', name: 'Violino', abbr: 'Vl.', clefs: ['treble'], transpose: 0, program: 41, sound: 'strings' },
  { id: 'viola', family: 'cordas', name: 'Viola', abbr: 'Vla.', clefs: ['alto'], transpose: 0, program: 42, sound: 'strings' },
  { id: 'cello', family: 'cordas', name: 'Violoncelo', abbr: 'Vc.', clefs: ['bass'], transpose: 0, program: 43, sound: 'strings' },
  { id: 'contrabass', family: 'cordas', name: 'Contrabaixo', abbr: 'Cb.', clefs: ['bass'], transpose: -12, program: 44, sound: 'strings' },
];

export const instById = (id: string): Instrument => INSTRUMENTS.find((i) => i.id === id) || INSTRUMENTS.find((i) => i.id === 'piano')!;

// Modelos (templates), como no assistente de nova partitura.
export const TEMPLATES: Template[] = [
  { id: 'piano', name: 'Piano', parts: ['piano'] },
  { id: 'voz-piano', name: 'Voz e piano', parts: ['voice', 'piano'] },
  { id: 'violao', name: 'Violão', parts: ['guitar'] },
  { id: 'satb', name: 'Coral SATB', parts: ['soprano', 'alto', 'tenor', 'bass-voice'] },
  { id: 'quarteto', name: 'Quarteto de cordas', parts: [['violin', 'Violino I', 'Vl. I'], ['violin', 'Violino II', 'Vl. II'], 'viola', 'cello'] },
  { id: 'banda', name: 'Banda (voz, guitarra, baixo, teclado, bateria)', parts: ['voice', 'eguitar', 'ebass', 'piano', 'drumset'] },
  { id: 'violao-tab', name: 'Violão com tablatura', parts: ['guitar'], tab: true },
  { id: 'bateria', name: 'Bateria', parts: ['drumset'] },
  { id: 'metais', name: 'Quinteto de metais', parts: [['trumpet', 'Trompete I', 'Tpt. I'], ['trumpet', 'Trompete II', 'Tpt. II'], 'horn', 'trombone', 'tuba'] },
  {
    id: 'orquestra', name: 'Orquestra sinfônica',
    parts: ['flute', 'oboe', 'clarinet', 'bassoon', 'horn', 'trumpet', 'trombone', 'tuba', 'timpani',
      ['violin', 'Violino I', 'Vl. I'], ['violin', 'Violino II', 'Vl. II'], 'viola', 'cello', 'contrabass'],
  },
  { id: 'vazio', name: 'Em branco (escolher instrumentos depois)', parts: ['piano'] },
];

// ---------- bateria ----------
// Posição na pauta (nota escrita) → peça da bateria (número de percussão General MIDI)
export interface DrumPiece { key: string; name: string; gm: number; x?: boolean }
export const DRUMS: DrumPiece[] = [
  { key: 'F4', name: 'Bombo', gm: 36 },
  { key: 'C5', name: 'Caixa', gm: 38 },
  { key: 'G5', name: 'Chimbal', gm: 42, x: true },
  { key: 'D4', name: 'Chimbal (pé)', gm: 44, x: true },
  { key: 'A5', name: 'Prato de ataque', gm: 49, x: true },
  { key: 'F5', name: 'Prato de condução', gm: 51, x: true },
  { key: 'E5', name: 'Tom 1', gm: 50 },
  { key: 'D5', name: 'Tom 2', gm: 47 },
  { key: 'A4', name: 'Surdo', gm: 43 },
  { key: 'B4', name: 'Aro (rimshot)', gm: 37, x: true },
];
export const drumAt = (step: string, oct: number) => DRUMS.find((d) => d.key === step + oct) || null;
export const drumByGm = (gm: number) => DRUMS.find((d) => d.gm === gm) || null;
export const isDrums = (instId: string) => instId === 'drumset';

// ---------- reconhecer instrumentos de arquivos importados (nomes em português, inglês, italiano…) ----------
const ALIASES: [string, string][] = ([
  ['piccolo', 'piccolo flautim ottavino'],
  ['recorder', 'recorder|flauta doce|blockflote|alto recorder|soprano recorder'],
  ['flute', 'flute|flauta|flauto|flutes|alto flute|flauta transversal'],
  ['oboe', 'oboe|oboi|english horn|cor anglais|corne ingles|corne inglese'],
  ['clarinet', 'clarinet|clarinete|clarinetto|clarinette|bass clarinet|clarone|clarinete baixo|clarinets'],
  ['bassoon', 'bassoon|fagote|fagotto|basson|contrabassoon|contrafagote|contrabasson'],
  ['altosax', 'alto sax|alto saxophone|saxofone alto|sax alto|soprano sax|soprano saxophone|saxofone soprano|saxophone|saxofone|sax'],
  ['tenorsax', 'tenor sax|tenor saxophone|saxofone tenor|sax tenor|baritone sax|baritone saxophone|saxofone baritono|sax baritono'],
  ['horn', 'horn|french horn|horn in f|trompa|corno|cor|horns|trompas'],
  ['trumpet', 'trumpet|trompete|tromba|trompette|cornet|cornetim|flugelhorn|trumpets|piccolo trumpet'],
  ['trombone', 'trombone|bass trombone|trombone baixo|trombones|tenor trombone'],
  ['tuba', 'tuba|euphonium|bombardino|sousaphone|tuba baixo'],
  ['timpani', 'timpani|timpano|timpanos|tympani|pauken|kettledrums'],
  ['xylophone', 'xylophone|xilofone|marimba|xylo'],
  ['glock', 'glockenspiel|glock|campanelli|bells|orchestra bells|celesta|celeste'],
  ['vibraphone', 'vibraphone|vibrafone|vibes|vibrafono'],
  ['drumset', 'drum set|drumset|drum kit|drums|bateria|kit|percussion|percussao|snare drum|caixa clara|bass drum'],
  ['epiano', 'electric piano|piano eletrico|rhodes|e piano|epiano'],
  ['organ', 'organ|orgao|organo|hammond|church organ|pipe organ|harmonium'],
  ['harp', 'harp|harpa|arpa|harpe'],
  ['piano', 'piano|pianoforte|grand piano|acoustic piano|keyboard|teclado|keys|harpsichord|cravo|clavicembalo'],
  ['soprano', 'soprano|sopranos|s|soprani|treble voice'],
  ['alto', 'alto|alto voice|contralto|mezzo soprano|mezzo|altos|a'],
  ['tenor', 'tenor|tenors|t|tenore'],
  ['bass-voice', 'bass voice|baritone|baritono|basso|bass singer|b'],
  ['voice', 'voice|voz|vocals|vocal|singer|cantor|cantora|melody|melodia|lead vocal|choir|coro|coral|canto'],
  ['eguitar', 'electric guitar|guitarra|guitarra eletrica|e guitar|lead guitar|rhythm guitar|distortion guitar|overdriven guitar'],
  ['guitar', 'guitar|violao|acoustic guitar|classical guitar|nylon guitar|steel guitar|chitarra|guitare|guitarra classica|violao de nylon'],
  ['ebass', 'electric bass|bass guitar|baixo eletrico|e bass|fretless bass|baixo|bass'],
  ['cavaquinho', 'cavaquinho|cavaco'],
  ['ukulele', 'ukulele|uke'],
  ['contrabass', 'contrabass|double bass|string bass|contrabaixo|contrabbasso|upright bass|basses|kontrabass'],
  ['cello', 'cello|violoncello|violoncelo|vc|vlc|celli|cellos|violoncelle'],
  ['viola', 'viola|violas|vla|alto (strings)|bratsche'],
  ['violin', 'violin|violino|violon|violine|vln|vl|vn|violins|violinos|fiddle|first violin|second violin'],
] as [string, string][]).flatMap(([id, list]) => (list.includes('|') ? list.split('|') : list.split(' ')).map((a) => [a, id] as [string, string]));
ALIASES.sort((a, b) => b[0].length - a[0].length); // os nomes mais longos primeiro ("bass clarinet" antes de "bass")

const norm = (s: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(in|em|en|in) ([a-g]|si|mi|fa|sol|la|re|do)( ?(b|♭|#|♯|flat|bemol))?\b/g, ' ')
  .replace(/[♭♯#.,;:()\[\]{}/\\_-]+/g, ' ')
  .replace(/\b(\d+|[ivx]+|solo|tutti|div)\b/g, ' ')
  .replace(/\s+/g, ' ').trim();

/** Acha o instrumento do catálogo pelo nome (e/ou som do MusicXML, ex.: "strings.violin"). */
export function matchInstrument(name: string, sound = '', program = 0): Instrument | null {
  for (const raw of [name, sound.replace(/\./g, ' ')]) {
    const n = norm(raw);
    if (!n) continue;
    let hit = INSTRUMENTS.find((i) => norm(i.name) === n) || null;
    if (!hit) for (const [a, id] of ALIASES) {
      if (a.length <= 2 ? n === a : (' ' + n + ' ').includes(' ' + a + ' ')) { hit = instById(id); break; }
    }
    if (hit) {
      // "Baixo" pode ser voz ou baixo elétrico: o som do arquivo decide
      if ((hit.id === 'bass-voice' || hit.id === 'ebass') && program) return program >= 33 && program <= 40 ? instById('ebass') : program >= 53 && program <= 55 ? instById('bass-voice') : hit;
      return hit;
    }
  }
  return byProgram(program);
}
function byProgram(program: number): Instrument | null {
  if (program > 0) {
    // sem nome reconhecido: usa o som General MIDI do arquivo
    const same = INSTRUMENTS.find((i) => i.program === program);
    if (same) return same;
  }
  return null;
}
