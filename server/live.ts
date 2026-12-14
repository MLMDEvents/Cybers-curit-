// Moteur temps réel : état de séance côté serveur, commandes de régie, votes et diffusion.
import type { WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/types.js';
import type { Config } from './config.js';
import type { StepContent } from './content/types.js';
import { sha256 } from './auth.js';
import { type RoundRow, type Session, Store } from './store.js';
import { isRevealed, personalize, phaseOf, phoneView, resolveVote, screenView } from './views.js';
import { buildBars, mailBars, PRIVACY_MIN, quizCopy } from './stats.js';

export class CommandError extends Error {
  constructor(message: string, public needConfirm = false, public status = 409) { super(message); }
}

interface Conn {
  ws: WebSocket;
  role: 'participant' | 'screen' | 'regie';
  sessionId: number;
  participantId?: number;
  lastAck?: Map<string, ServerMsg>; // idempotence des requêtes de vote (reqId)
}

export interface CommandDef { cmd: string; label: string; primary?: boolean; confirm?: string; args?: Record<string, unknown>; danger?: boolean }

export class Hub {
  conns = new Map<number, Set<Conn>>();
  private countTimers = new Map<number, NodeJS.Timeout>();
  private regieTimers = new Map<number, NodeJS.Timeout>();

  constructor(public store: Store, public cfg: Config) {}

  // ---------- Connexions ----------
  attach(ws: WebSocket, msg: ClientMsg, regieUser: string | null): Conn | null {
    if (msg.type !== 'hello') return null;
    let conn: Conn | null = null;
    if (msg.role === 'participant') {
      const s = this.store.byCode(msg.code);
      if (!s || s.status === 'draft') { this.send(ws, { type: 'error', code: 'unknown_session', message: 'Séance introuvable.' }); return null; }
      const p = this.store.db.prepare('SELECT id FROM participants WHERE token_hash = ? AND session_id = ?').get(sha256(String(msg.token)), s.id) as { id: number } | undefined;
      if (!p) { this.send(ws, { type: 'error', code: 'unknown_token', message: 'Jeton inconnu pour cette séance.' }); return null; }
      conn = { ws, role: 'participant', sessionId: s.id, participantId: p.id, lastAck: new Map() };
    } else if (msg.role === 'screen') {
      const s = this.store.byCode(msg.code);
      if (!s || !msg.key || s.projection_key !== msg.key) { this.send(ws, { type: 'error', code: 'forbidden', message: 'Lien de projection invalide.' }); return null; }
      conn = { ws, role: 'screen', sessionId: s.id };
    } else if (msg.role === 'regie') {
      if (!regieUser) { this.send(ws, { type: 'error', code: 'forbidden', message: 'Authentification de régie requise.' }); return null; }
      if (!this.store.get(Number(msg.sessionId))) return null;
      conn = { ws, role: 'regie', sessionId: Number(msg.sessionId) };
    }
    if (!conn) return null;
    let set = this.conns.get(conn.sessionId);
    if (!set) this.conns.set(conn.sessionId, (set = new Set()));
    set.add(conn);
    // Instantané à jour avant toute action.
    this.sendSnapshot(conn);
    if (conn.role === 'participant') this.scheduleRegie(conn.sessionId);
    return conn;
  }

  detach(conn: Conn) {
    this.conns.get(conn.sessionId)?.delete(conn);
    if (conn.role === 'participant') this.scheduleRegie(conn.sessionId);
  }

  activeDevices(sessionId: number): number {
    const ids = new Set<number>();
    for (const c of this.conns.get(sessionId) ?? []) if (c.role === 'participant' && c.participantId) ids.add(c.participantId);
    return ids.size;
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  }

  publicUrl() { return this.cfg.publicBaseUrl; }

  sendSnapshot(conn: Conn, base?: { phone?: ReturnType<typeof phoneView>; screen?: ReturnType<typeof screenView> }) {
    const s = this.store.get(conn.sessionId);
    if (!s) return;
    const session = this.store.publicInfo(s, this.cfg.mode === 'demo');
    const phase = phaseOf(this.store, s);
    if (conn.role === 'participant') {
      const v = base?.phone ?? phoneView(this.store, s);
      const { view, mine } = personalize(this.store, s, v, conn.participantId!);
      this.send(conn.ws, { type: 'snapshot', version: s.state_version, session, phase, view, mine });
    } else if (conn.role === 'screen') {
      const view = base?.screen ?? screenView(this.store, s, this.publicUrl());
      this.send(conn.ws, { type: 'snapshot', version: s.state_version, session, phase, view });
    } else {
      this.send(conn.ws, { type: 'regie', data: this.regieData(s) });
    }
  }

  /** Diffuse l'état à jour à tous les appareils de la séance. */
  broadcast(sessionId: number) {
    const s = this.store.get(sessionId);
    if (!s) return;
    const phone = phoneView(this.store, s);
    const screen = screenView(this.store, s, this.publicUrl());
    for (const c of this.conns.get(sessionId) ?? []) this.sendSnapshot(c, { phone, screen });
  }

  /** Nombre de réponses : regroupé toutes les 250 ms vers la projection et la régie. */
  private scheduleCount(sessionId: number) {
    if (this.countTimers.has(sessionId)) return;
    this.countTimers.set(sessionId, setTimeout(() => {
      this.countTimers.delete(sessionId);
      const s = this.store.get(sessionId);
      if (!s) return;
      const step = s.content.conduct[s.state.stepIndex];
      const round = step ? this.store.latestRound(sessionId, step.id) : undefined;
      const count = round ? this.store.total(round) : 0;
      for (const c of this.conns.get(sessionId) ?? []) if (c.role === 'screen') this.send(c.ws, { type: 'count', version: s.state_version, count });
      this.scheduleRegie(sessionId);
    }, 250));
  }

  private scheduleRegie(sessionId: number) {
    if (this.regieTimers.has(sessionId)) return;
    this.regieTimers.set(sessionId, setTimeout(() => {
      this.regieTimers.delete(sessionId);
      for (const c of this.conns.get(sessionId) ?? []) if (c.role === 'regie') this.sendSnapshot(c);
    }, 300));
  }

  // ---------- Votes ----------
  handleVote(conn: Conn, msg: Extract<ClientMsg, { type: 'vote' }>) {
    const reqId = String(msg.reqId ?? '').slice(0, 64);
    const roundId = String(msg.roundId ?? '');
    const nack = (reason: 'closed' | 'stale' | 'invalid' | 'not_member'): ServerMsg => ({ type: 'vote_ack', reqId, roundId, ok: false, reason });
    if (conn.role !== 'participant' || !conn.participantId) return this.send(conn.ws, nack('not_member'));
    const prev = reqId ? conn.lastAck?.get(reqId) : undefined;
    if (prev) return this.send(conn.ws, prev); // répétition : aucun effet supplémentaire
    const s = this.store.get(conn.sessionId);
    const round = this.store.roundByPublicId(roundId);
    let reply: ServerMsg;
    if (!s || !round || round.session_id !== s.id) reply = nack('not_member');
    else if (s.status !== 'open') reply = nack('closed');
    else {
      const step = s.content.conduct[s.state.stepIndex];
      const latest = step ? this.store.latestRound(s.id, step.id) : undefined;
      if (!latest || latest.id !== round.id) reply = nack(round.status === 'open' ? 'stale' : 'closed');
      else if (round.status !== 'open' || s.state.paused) reply = nack('closed');
      else {
        const item = resolveVote(s.content, step);
        const choice = String(msg.choice ?? '');
        if (!item || !item.options.some((o) => o.id === choice)) reply = nack('invalid');
        else {
          this.store.upsertVote(round.id, conn.participantId, choice);
          reply = { type: 'vote_ack', reqId, roundId, ok: true, choice };
          this.scheduleCount(s.id);
          // Autres onglets du même navigateur : même participant, on synchronise leur sélection.
          for (const c of this.conns.get(s.id) ?? []) {
            if (c !== conn && c.participantId === conn.participantId) this.sendSnapshot(c);
          }
        }
      }
    }
    if (reqId) {
      conn.lastAck!.set(reqId, reply);
      if (conn.lastAck!.size > 50) conn.lastAck!.delete(conn.lastAck!.keys().next().value!);
    }
    this.send(conn.ws, reply);
  }

  // ---------- Commandes de régie ----------
  private currentStep(s: Session): StepContent | undefined { return s.content.conduct[s.state.stepIndex]; }

  private currentRound(s: Session): RoundRow | undefined {
    const step = this.currentStep(s);
    return step ? this.store.latestRound(s.id, step.id) : undefined;
  }

  /** Clôture définitive des sondages d'habitudes : ne garder que les agrégats. */
  private finalizeStep(s: Session, step: StepContent | undefined) {
    if (!step || step.kind !== 'vote') return;
    const r = this.store.latestRound(s.id, step.id);
    if (r && r.kind === 'habit' && r.status === 'closed') this.store.aggregate(r);
  }

  private closeOpenRounds(s: Session) {
    for (const r of this.store.roundsFor(s.id)) if (r.status === 'open') this.store.setRoundStatus(r.id, 'closed');
  }

  private goTo(s: Session, index: number, confirmed: boolean) {
    if (index < 0 || index >= s.content.conduct.length) throw new CommandError('Étape inexistante.');
    if (!s.state.started) throw new CommandError('Démarrez d’abord la séance.');
    const cur = this.currentStep(s);
    const round = this.currentRound(s);
    if (round?.status === 'open') {
      if (!confirmed) throw new CommandError('Le vote en cours est ouvert. Le clôturer et quitter cette étape ?', true);
      this.store.setRoundStatus(round.id, 'closed');
    } else if (cur?.kind === 'vote' && !round && index > s.state.stepIndex && !confirmed) {
      throw new CommandError(`Sauter le vote « ${cur.title} » sans l’ouvrir ?`, true);
    }
    this.finalizeStep(s, cur);
    s.state.stepIndex = index;
    s.state.paused = false;
    s.state.qr = false;
    s.state.detail = 'overview';
    const next = s.content.conduct[index];
    if (next.kind === 'timeline' && s.state.timeline === 0) s.state.timeline = 0;
    if (next.kind === 'end') { this.closeOpenRounds(s); s.state.ended = true; }
    if (next.kind === 'poll_results') {
      const st = s.content.conduct.find((x) => x.ref === `poll:${next.ref}`);
      const r = st ? this.store.latestRound(s.id, st.id) : undefined;
      if (r && r.status === 'closed') this.store.aggregate(r);
    }
  }

  command(sessionId: number, cmd: string, args: Record<string, unknown> = {}, confirmed = false): void {
    const s = this.store.get(sessionId);
    if (!s) throw new CommandError('Séance introuvable.', false, 404);
    if (s.status !== 'open') throw new CommandError('La séance doit être ouverte pour être pilotée.');
    const st = s.state;
    const step = this.currentStep(s);
    const round = this.currentRound(s);

    switch (cmd) {
      case 'show_qr': st.qr = args.on !== false; break;
      case 'start':
        if (st.started) throw new CommandError('La séance est déjà démarrée.');
        st.started = true; st.stepIndex = 0; st.startedAt = Date.now();
        break;
      case 'next': this.goTo(s, st.stepIndex + 1, confirmed); break;
      case 'prev': this.goTo(s, st.stepIndex - 1, confirmed); break;
      case 'goto': this.goTo(s, Number(args.index), confirmed); break;
      case 'open_vote': {
        if (!step || step.kind !== 'vote') throw new CommandError('Aucun vote à cette étape.');
        if (st.paused) throw new CommandError('Reprenez la séance avant d’ouvrir un vote.');
        if (round) throw new CommandError(round.status === 'open' ? 'Le vote est déjà ouvert.' : 'Ce vote a déjà eu lieu. Utilisez « Rouvrir » ou « Relancer ».');
        const item = resolveVote(s.content, step)!;
        this.store.createRound(s.id, step.id, step.ref!, item.kind, item.durationSec);
        break;
      }
      case 'extend':
        if (!round || round.status !== 'open') throw new CommandError('Aucun vote ouvert à prolonger.');
        this.store.extendRound(round.id, Math.min(120, Math.max(5, Number(args.sec) || 15)));
        break;
      case 'close_vote':
        if (!round || round.status !== 'open') throw new CommandError('Aucun vote ouvert.');
        this.store.setRoundStatus(round.id, 'closed');
        break;
      case 'reopen': {
        if (!round || round.status !== 'closed') throw new CommandError('Seul un vote clos et non révélé peut être rouvert.');
        if (round.kind === 'rib') {
          const later = this.store.roundsFor(s.id).some((r) => r.id > round.id && r.kind === 'rib');
          if (later) throw new CommandError('Le second tour a déjà eu lieu : le premier tour est figé.');
        }
        if (!confirmed) throw new CommandError('Rouvrir ce vote avant la révélation ?', true);
        this.store.setRoundStatus(round.id, 'open');
        break;
      }
      case 'relaunch': {
        if (!step || step.kind !== 'vote' || !round || round.status === 'open') throw new CommandError('Rien à relancer.');
        if (round.kind === 'quiz' || round.kind === 'rib') throw new CommandError('Les votes du quiz et du RIB ne se relancent pas.');
        if (!confirmed) throw new CommandError('Relancer crée un nouveau tour vide. Continuer ?', true);
        const item = resolveVote(s.content, step)!;
        this.store.createRound(s.id, step.id, step.ref!, item.kind, item.durationSec);
        break;
      }
      case 'reveal': {
        if (step?.kind === 'quiz_reveal') {
          const mailSteps = s.content.conduct.filter((x) => x.ref?.startsWith('mail:'));
          if (mailSteps.some((x) => this.store.latestRound(s.id, x.id)?.status === 'open')) throw new CommandError('Un vote de mail est encore ouvert.');
          st.revealed = { ...st.revealed, [step.id]: true };
          st.detail = 'overview';
        } else if (step?.kind === 'vote' && step.revealable && round?.status === 'closed') {
          this.store.setRoundStatus(round.id, 'revealed');
        } else throw new CommandError('Rien à révéler à cette étape (clôturez d’abord le vote).');
        break;
      }
      case 'detail': {
        if (step?.kind !== 'quiz_reveal' || !isRevealed(this.store, s, step)) throw new CommandError('La correction n’est pas révélée.');
        const d = String(args.detail ?? 'overview');
        if (!/^(overview|pair_03_04|pair_08_09|\d{2})$/.test(d)) throw new CommandError('Détail inconnu.');
        st.detail = d;
        break;
      }
      case 'timeline_next':
        if (step?.kind !== 'timeline') throw new CommandError('La frise n’est pas à l’écran.');
        st.timeline = Math.min(s.content.timeline.length, st.timeline + 1);
        break;
      case 'timeline_prev':
        st.timeline = Math.max(0, st.timeline - 1);
        break;
      case 'pause':
        if (round?.status === 'open') throw new CommandError('Clôturez le vote avant la pause scène.');
        st.paused = true; break;
      case 'resume': st.paused = false; break;
      case 'finish': {
        if (!confirmed) throw new CommandError('Terminer la conférence ? Tous les votes seront fermés.', true);
        if (!st.started) { st.started = true; st.startedAt = Date.now(); }
        this.closeOpenRounds(s);
        for (const r of this.store.roundsFor(s.id)) if (r.kind === 'habit' && r.status === 'closed') this.store.aggregate(r);
        st.stepIndex = s.content.conduct.findIndex((x) => x.kind === 'end');
        st.ended = true; st.paused = false; st.qr = false;
        break;
      }
      default: throw new CommandError('Commande inconnue.', false, 400);
    }
    this.store.saveState(s);
    this.broadcast(s.id);
  }

  /** Fermeture de la séance : votes fermés, seuls les agrégats sont conservés, jetons supprimés. */
  closeSession(sessionId: number) {
    const s = this.store.get(sessionId);
    if (!s) return;
    this.store.db.transaction(() => {
      this.closeOpenRounds(s);
      for (const r of this.store.roundsFor(s.id)) this.store.aggregate(r);
      this.store.db.prepare('DELETE FROM participants WHERE session_id = ?').run(s.id);
      this.store.setStatus(s.id, 'closed');
    })();
    const fresh = this.store.get(sessionId)!;
    this.store.saveState(fresh);
    this.broadcast(sessionId);
  }

  // ---------- Commandes disponibles selon l'état ----------
  availableCommands(s: Session): CommandDef[] {
    const out: CommandDef[] = [];
    const st = s.state;
    if (s.status !== 'open') return out;
    if (!st.started) {
      out.push({ cmd: 'start', label: 'Démarrer', primary: true });
      out.push({ cmd: 'show_qr', label: st.qr ? 'Masquer le QR' : 'Afficher le QR', args: { on: !st.qr } });
      return out;
    }
    const step = this.currentStep(s);
    const round = this.currentRound(s);
    const hasNext = st.stepIndex < s.content.conduct.length - 1;
    const nextTitle = s.content.conduct[st.stepIndex + 1]?.title;
    let primary: CommandDef | null = null;
    if (st.paused) primary = { cmd: 'resume', label: 'Reprendre' };
    else if (step?.kind === 'vote') {
      if (!round) {
        primary = { cmd: 'open_vote', label: 'Ouvrir le vote' };
        if (hasNext) out.push({ cmd: 'next', label: 'Sauter ce vote', confirm: 'skip' });
      } else if (round.status === 'open') {
        primary = { cmd: 'close_vote', label: 'Clôturer' };
        out.push({ cmd: 'extend', label: 'Prolonger +15 s', args: { sec: 15 } });
      } else {
        if (round.status === 'closed') {
          const ribLocked = round.kind === 'rib' && this.store.roundsFor(s.id).some((r) => r.id > round.id && r.kind === 'rib');
          if (!ribLocked) out.push({ cmd: 'reopen', label: 'Rouvrir', confirm: 'reopen' });
          if (step.revealable) out.push({ cmd: 'reveal', label: 'Révéler' });
        }
        if (round.kind === 'habit' || round.kind === 'trial') out.push({ cmd: 'relaunch', label: 'Relancer (nouveau tour)', confirm: 'relaunch' });
      }
    } else if (step?.kind === 'quiz_reveal' && !isRevealed(this.store, s, step)) {
      primary = { cmd: 'reveal', label: 'Révéler la correction' };
    } else if (step?.kind === 'timeline' && st.timeline < s.content.timeline.length) {
      primary = { cmd: 'timeline_next', label: `Frise : étape ${st.timeline + 1} sur ${s.content.timeline.length}` };
    }
    if (!primary && hasNext && !st.paused) primary = { cmd: 'next', label: `Suivant : ${nextTitle}` };
    else if (hasNext && !st.paused && !(round?.status === 'open')) out.push({ cmd: 'next', label: 'Suivant', confirm: step?.kind === 'vote' && !round ? 'skip' : undefined });
    if (primary) out.unshift({ ...primary, primary: true });
    if (step?.kind === 'timeline' && st.timeline > 0) out.push({ cmd: 'timeline_prev', label: 'Frise : retirer une étape' });
    if (st.stepIndex > 0 && !(round?.status === 'open')) out.push({ cmd: 'prev', label: 'Précédent (lecture)' });
    if (!st.paused && !(round?.status === 'open')) out.push({ cmd: 'pause', label: 'Pause scène' });
    out.push({ cmd: 'show_qr', label: st.qr ? 'Masquer le QR' : 'Afficher le QR', args: { on: !st.qr } });
    if (!st.ended) out.push({ cmd: 'finish', label: 'Terminer', confirm: 'finish', danger: true });
    return out;
  }

  // ---------- Données de régie (privées) ----------
  regieData(s: Session) {
    const rounds = this.store.roundsFor(s.id);
    const latestByStep = new Map<string, RoundRow>();
    for (const r of rounds) latestByStep.set(r.step_id, r);
    const steps = s.content.conduct.map((step, i) => {
      const r = latestByStep.get(step.id);
      return {
        index: i, id: step.id, time: step.time, title: step.title, kind: step.kind,
        state: i === s.state.stepIndex ? 'live' : i < s.state.stepIndex ? 'past' : 'todo',
        round: r ? { status: r.status, total: this.store.total(r), attempt: r.attempt } : null,
        cue: step.cue ?? null, note: step.note ?? null, media: step.media ?? null,
      };
    });
    const step = this.currentStep(s);
    const round = this.currentRound(s);
    const nextIndex = s.state.started ? s.state.stepIndex + 1 : 0;
    const pub = this.publicUrl();
    let results: unknown = null;
    if (round && step) {
      const item = resolveVote(s.content, step);
      const counts = this.store.counts(round);
      if (item?.mail) results = mailBars(counts);
      else if (item?.poll) results = buildBars(item.poll.options, counts, { habit: item.poll.kind === 'habit' });
    }
    return {
      session: {
        id: s.id, code: s.code, title: s.title, city: s.city, client: s.client, date: s.date, logo: s.logo, accent: s.accent,
        report_contact: s.report_contact, status: s.status, rehearsal: !!s.rehearsal, frozen: !!s.content_frozen, retention_days: s.retention_days,
      },
      demo: this.cfg.mode === 'demo',
      state: s.state,
      version: s.state_version,
      phase: phaseOf(this.store, s),
      steps,
      round: round ? {
        id: round.public_id, status: round.status, openedAt: round.opened_at, closedAt: round.closed_at,
        plannedSec: round.planned_sec, extraSec: round.extra_sec, total: this.store.total(round), attempt: round.attempt,
      } : null,
      results,
      privacyMin: PRIVACY_MIN,
      activeDevices: this.activeDevices(s.id),
      participants: this.store.participantsCount(s.id),
      now: Date.now(),
      live: {
        phone: phoneView(this.store, s),
        screen: screenView(this.store, s, pub),
      },
      next: nextIndex < s.content.conduct.length ? {
        index: nextIndex,
        title: s.content.conduct[nextIndex].title,
        phone: phoneView(this.store, s, { preview: true, stepIndex: nextIndex }),
        screen: screenView(this.store, s, pub, { preview: true, stepIndex: nextIndex }),
      } : null,
      commands: this.availableCommands(s),
      links: {
        participant: `${pub}/s/${s.code}`,
        projection: `${pub}/ecran/${s.code}?k=${s.projection_key}`,
        short: pub.replace(/^https?:\/\//, ''),
      },
      qrProblem: this.cfg.publicUrlProblem,
      quizPreview: quizCopy(s.content.mails, {}).items.length,
    };
  }
}
