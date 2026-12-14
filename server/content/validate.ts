import type { Content } from './types.js';

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans I, L, O, 0, 1
export const CODE_RE = /^[A-HJKMNP-Z2-9]{6,10}$/;

function timeToSec(t: string): number | null {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

/** Valide un lot de contenus. Retourne la liste des erreurs (vide si valide). */
export function validateContent(c: unknown): string[] {
  const errors: string[] = [];
  const content = c as Content;
  if (!content || typeof content !== 'object') return ['Contenu absent ou illisible.'];
  if (content.version !== 1) errors.push('Version de contenu inconnue (attendu : 1).');

  // ---- Les dix mails
  const mails = Array.isArray(content.mails) ? content.mails : [];
  if (mails.length !== 10) errors.push(`Il faut exactement 10 mails (reçu : ${mails.length}).`);
  const ids = new Set(mails.map((m) => m?.id));
  if (ids.size !== mails.length) errors.push('Les identifiants des mails doivent être distincts.');
  const fiables = mails.filter((m) => m?.verdict === 'fiable').length;
  const faux = mails.filter((m) => m?.verdict === 'non_fiable').length;
  if (fiables !== 8 || faux !== 2) errors.push(`Il faut 8 mails fiables et 2 non fiables (reçu : ${fiables} fiables, ${faux} non fiables).`);
  mails.forEach((m, i) => {
    for (const k of ['id', 'mailboxLabel', 'dateLabel', 'known', 'fromName', 'fromAddress', 'subject', 'shortSubject', 'body', 'correction', 'clue'] as const) {
      if (typeof m?.[k] !== 'string' || !m[k].trim()) errors.push(`Mail n° ${i + 1} : champ « ${k} » manquant.`);
    }
    if (m && !['fiable', 'non_fiable'].includes(m.verdict)) errors.push(`Mail n° ${i + 1} : verdict invalide.`);
    if (m && /https?:\/\//i.test(`${m.body} ${m.subject}`)) errors.push(`Mail n° ${i + 1} : aucun lien n’est autorisé dans la simulation.`);
    if (m && !(m.durationSec > 0)) errors.push(`Mail n° ${i + 1} : durée invalide.`);
  });

  // ---- Sondages
  const polls = Array.isArray(content.polls) ? content.polls : [];
  const pollIds = new Set<string>();
  for (const p of polls) {
    if (!p?.id || pollIds.has(p.id)) errors.push(`Sondage « ${p?.id} » : identifiant absent ou en double.`);
    pollIds.add(p?.id);
    if (!['trial', 'habit', 'rib'].includes(p?.kind)) errors.push(`Sondage « ${p?.id} » : type invalide.`);
    if (!p?.question?.trim()) errors.push(`Sondage « ${p?.id} » : question manquante.`);
    const opts = Array.isArray(p?.options) ? p.options : [];
    if (opts.length < 2) errors.push(`Sondage « ${p?.id} » : au moins deux choix.`);
    if (new Set(opts.map((o) => o.id)).size !== opts.length) errors.push(`Sondage « ${p?.id} » : choix en double.`);
    if (opts.some((o) => !o.label?.trim())) errors.push(`Sondage « ${p?.id} » : libellé de choix vide.`);
    if (p?.kind === 'habit' && !opts.some((o) => o.preferNot)) errors.push(`Sondage « ${p?.id} » : il manque « Je préfère ne pas répondre ».`);
  }
  if (polls.filter((p) => p.kind === 'habit').length !== 3) errors.push('Il faut exactement trois sondages sur les mots de passe.');

  // ---- RIB : deux tours strictement comparables
  const rib = content.rib;
  if (!rib || !Array.isArray(rib.rounds) || rib.rounds.length !== 2) {
    errors.push('Le vote RIB doit comporter deux tours.');
  } else {
    const [a, b] = rib.rounds.map((id) => polls.find((p) => p.id === id));
    if (!a || !b) errors.push('Tours RIB introuvables dans les sondages.');
    else {
      if (a.kind !== 'rib' || b.kind !== 'rib') errors.push('Les tours RIB doivent être de type « rib ».');
      const same = a.question === b.question && a.options.length === b.options.length &&
        a.options.every((o, i) => o.id === b.options[i].id && o.label === b.options[i].label);
      if (!same) errors.push('Les deux tours RIB doivent avoir exactement les mêmes textes et le même ordre.');
      if (!a.options.some((o) => o.id === rib.answer)) errors.push('La réponse attendue du RIB ne correspond à aucun choix.');
    }
    if (rib.rounds[0] === rib.rounds[1]) errors.push('Les deux tours RIB doivent être distincts.');
  }

  // ---- Conduite
  const steps = Array.isArray(content.conduct) ? content.conduct : [];
  if (!steps.length) errors.push('La conduite est vide.');
  const stepIds = new Set<string>();
  let prev = -1;
  const mailOrder: string[] = [];
  for (const s of steps) {
    if (!s?.id || stepIds.has(s.id)) errors.push(`Étape « ${s?.id} » : identifiant absent ou en double.`);
    stepIds.add(s?.id);
    const t = timeToSec(s?.time ?? '');
    if (t === null) errors.push(`Étape « ${s?.id} » : horaire invalide (format HH:MM).`);
    else {
      if (t < prev) errors.push(`Étape « ${s.id} » : horaires non croissants.`);
      if (t > 2 * 3600) errors.push(`Étape « ${s.id} » : dépasse 02:00.`);
      prev = t;
    }
    if (s?.kind === 'vote') {
      const [type, id] = String(s.ref ?? '').split(':');
      if (type === 'mail') { if (!ids.has(id)) errors.push(`Étape « ${s.id} » : mail ${id} inconnu.`); mailOrder.push(id); }
      else if (type === 'poll') { if (!pollIds.has(id)) errors.push(`Étape « ${s.id} » : sondage ${id} inconnu.`); }
      else errors.push(`Étape « ${s.id} » : référence de vote invalide.`);
    }
    if (s?.kind === 'poll_results' && !polls.some((p) => p.id === s.ref && p.kind === 'habit')) errors.push(`Étape « ${s?.id} » : sondage d’habitudes introuvable.`);
    if (s?.media && !/^[\w.-]+\.(mp4|webm|mov|m4v|png|jpg|jpeg)$/i.test(s.media)) errors.push(`Étape « ${s.id} » : nom de média non autorisé.`);
  }
  if (mailOrder.length !== 10 || new Set(mailOrder).size !== 10) errors.push('La conduite doit présenter chacun des dix mails une seule fois.');
  if (!steps.some((s) => s.kind === 'quiz_reveal')) errors.push('La conduite doit contenir la correction du quiz.');
  if (!steps.some((s) => s.kind === 'end')) errors.push('La conduite doit se terminer par l’étape de fin.');

  if (!Array.isArray(content.timeline) || content.timeline.length !== 5) errors.push('La frise doit comporter cinq décisions.');
  if (!content.card || content.card.work?.length < 1 || content.card.home?.length < 1) errors.push('La carte « Mon premier geste » doit proposer des choix.');
  if (!Array.isArray(content.gestures) || content.gestures.length !== 3) errors.push('Il faut exactement trois gestes.');
  return errors;
}

export function validateCode(code: string): string | null {
  if (typeof code !== 'string' || code.length < 6) return 'Le code d’accès public doit compter au moins six caractères.';
  if (!CODE_RE.test(code)) return 'Le code doit utiliser des majuscules et chiffres lisibles (sans I, L, O, 0, 1).';
  return null;
}

export { timeToSec };
