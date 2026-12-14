import { describe, expect, it } from 'vitest';
import { defaultContent } from '../server/content/defaultContent.js';
import { validateContent, validateCode } from '../server/content/validate.js';
import { buildBars, quizCopy, ribComparison, scoreSentence } from '../server/stats.js';

const G = 'fiable', R = 'non_fiable';
const answers = (arr: string[]) => Object.fromEntries(arr.map((v, i) => [String(i + 1).padStart(2, '0'), v]));

describe('Lot de contenus', () => {
  it('le lot de démonstration est valide', () => {
    expect(validateContent(defaultContent())).toEqual([]);
  });
  it('ordre des dix mails, I majuscule de « aIto », adresses 08/09 identiques', () => {
    const c = defaultContent();
    expect(c.mails.map((m) => m.id)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10']);
    const votes = c.conduct.filter((s) => s.ref?.startsWith('mail:')).map((s) => s.ref);
    expect(votes).toEqual(c.mails.map((m) => `mail:${m.id}`));
    expect(c.mails[3].fromAddress).toBe('contact@cabinet-aIto.example');
    expect(c.mails[3].fromAddress.charCodeAt(17)).toBe('I'.charCodeAt(0));
    expect(c.mails[2].fromAddress).toBe('contact@cabinet-alto.example');
    expect(c.mails[7].fromAddress).toBe(c.mails[8].fromAddress);
    expect(c.mails[7].fromAddress).toBe('louis@atelier-orme.example');
  });
  it('refuse un lot de neuf mails', () => {
    const c = defaultContent();
    c.mails.pop();
    expect(validateContent(c).join(' ')).toMatch(/exactement 10 mails/);
  });
  it('refuse trois faux', () => {
    const c = defaultContent();
    c.mails[0].verdict = 'non_fiable';
    expect(validateContent(c).join(' ')).toMatch(/8 mails fiables et 2 non fiables/);
  });
  it('refuse des identifiants en double', () => {
    const c = defaultContent();
    c.mails[1].id = '01';
    expect(validateContent(c).join(' ')).toMatch(/distincts/);
  });
  it('refuse deux tours RIB différents', () => {
    const c = defaultContent();
    c.polls.find((p) => p.id === 'rib_2')!.options[0].label = 'autre';
    expect(validateContent(c).join(' ')).toMatch(/mêmes textes/);
  });
  it('code public : six caractères minimum', () => {
    expect(validateCode('AB3')).toMatch(/six caractères/);
    expect(validateCode('ABCDE2')).toBeNull();
    expect(validateCode('ABCDEI')).toMatch(/lisibles/);
  });
});

describe('Score du quiz', () => {
  const mails = defaultContent().mails;
  it('vert ×3, rouge, vert ×4, rouge, vert → 10/10', () => {
    const c = quizCopy(mails, answers([G, G, G, R, G, G, G, G, R, G]));
    expect(c.correct).toBe(10);
    expect(scoreSentence(c)).toBe('10 bonnes réponses sur 10');
  });
  it('tout vert → 8/10 ; tout rouge → 2/10', () => {
    expect(quizCopy(mails, answers(Array(10).fill(G))).correct).toBe(8);
    expect(quizCopy(mails, answers(Array(10).fill(R))).correct).toBe(2);
  });
  it('retardataire : « 6 bonnes réponses sur 8 votes, 2 sans réponse »', () => {
    const a = answers([G, G, G, R, G, G, G, G, R, G]);
    delete a['01']; delete a['02'];
    a['05'] = R; a['06'] = R; // deux erreurs
    const c = quizCopy(mails, a);
    expect(scoreSentence(c)).toBe('6 bonnes réponses sur 8 votes, 2 sans réponse');
  });
  it('aucun vote : corrigé seul', () => {
    expect(scoreSentence(quizCopy(mails, {}))).toMatch(/pas voté/);
  });
});

describe('Sondages et RIB', () => {
  const c = defaultContent();
  const habit = c.polls.find((p) => p.id === 'pwd_format')!;
  it('zéro réponse et quatre réponses : résultat masqué ; cinq : affiché', () => {
    expect(buildBars(habit.options, {}, { habit: true }).masked).toBe(true);
    expect(buildBars(habit.options, { court: 4 }, { habit: true }).masked).toBe(true);
    const five = buildBars(habit.options, { court: 3, np: 2 }, { habit: true });
    expect(five.masked).toBeUndefined();
    expect(five.rows.find((r) => r.id === 'np')!.pct).toBe(40); // « préfère ne pas répondre » inclus dans le total
  });
  it('total nul : 0 %', () => {
    expect(buildBars(habit.options, {}).rows.every((r) => r.pct === 0)).toBe(true);
  });
  it('RIB : 20/50 puis 45/60 → 40 %, 75 %, +35 points', () => {
    const r = ribComparison(c, { A: 20, B: 10, C: 20 }, { A: 5, B: 10, C: 45 });
    expect(r.before.total).toBe(50);
    expect(r.after.total).toBe(60);
    expect(r.before.rows.find((x) => x.id === 'C')!.pct).toBe(40);
    expect(r.after.rows.find((x) => x.id === 'C')!.pct).toBe(75);
    expect(r.deltaPoints).toBe(35);
  });
  it('RIB : un tour sans vote → comparaison indisponible', () => {
    expect(ribComparison(c, {}, { C: 3 }).deltaPoints).toBeNull();
  });
});
