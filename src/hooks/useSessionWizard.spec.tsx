import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/localStorageRepository';
import { makeFreePlayConfig, makePlayer, makeSession, makeTeam } from '../test/fixtures';
import { Division, Game, Player, Session, Team, TournamentConfig } from '../types';
import { useSessionWizard } from './useSessionWizard';

interface HarnessInput {
  initialSession: Session | null;
  players: Player[];
  initialSessions?: Session[];
  initialTeams?: Team[];
}

function useHarness({ initialSession, players, initialSessions, initialTeams }: HarnessInput) {
  const [activeSession, setActiveSession] = useState<Session | null>(initialSession);
  const [sessions, setSessions] = useState<Session[]>(initialSessions ?? []);
  const [teams, setTeams] = useState<Team[]>(initialTeams ?? []);
  const [games, setGames] = useState<Game[]>([]);
  const [page, setPage] = useState<string | null>(null);
  const wizard = useSessionWizard({
    players,
    activeSession,
    setActiveSession,
    setSessions,
    setTeams,
    setGames,
    setPage,
    sessions,
    teams,
  });
  return { wizard, activeSession, sessions, teams, games, page };
}

function makePlayers(count: number): Player[] {
  return Array.from({ length: count }, (_, i) => makePlayer(`p${i + 1}`));
}

function makeDraftSession(overrides: Partial<Session> = {}): Session {
  return makeSession('s1', {
    status: 'draft',
    config: makeFreePlayConfig({ balanceSpeed: 'fast' }),
    ...overrides,
  });
}

function makeDivision(teams: Team[]): Division {
  return { teams, penalty: 0, score: 0 };
}

const tournamentConfig: TournamentConfig = {
  type: 'tournament',
  format: 'round_robin',
  teamCount: 3,
  useGroupStage: false,
  roundTrip: false,
  maxPoints: 15,
  tieBreakMethod: 'direct_3',
  victoryRule: 'direct_3',
  hasFinal: false,
  hasThirdPlaceMatch: false,
  classificationPoints: { win: 3, loss: 0, walkoverWin: 3, walkoverLoss: 0 },
  standingsRules: [
    'classificationPoints',
    'wins',
    'pointDifference',
    'pointsFor',
    'headToHead',
    'pointsAgainst',
  ],
};

describe('useSessionWizard', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('navegação entre steps', () => {
    it('nextStep, prevStep e goToStep controlam o passo atual', () => {
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );
      expect(result.current.wizard.wizardStep).toBe(0);

      act(() => result.current.wizard.nextStep());
      expect(result.current.wizard.wizardStep).toBe(1);

      act(() => result.current.wizard.prevStep());
      expect(result.current.wizard.wizardStep).toBe(0);

      act(() => result.current.wizard.goToStep(4));
      expect(result.current.wizard.wizardStep).toBe(4);
    });
  });

  describe('updateSession e seleção de atletas', () => {
    it('updateSession aplica o patch e atualiza updatedAt', () => {
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );
      act(() => result.current.wizard.updateSession({ name: 'Sessão Editada' }));
      expect(result.current.activeSession!.name).toBe('Sessão Editada');
      expect(result.current.activeSession!.updatedAt).not.toBe('2026-01-01T12:00:00.000Z');
    });

    it('togglePlayer adiciona, remove e limpa o erro de validação de atletas', () => {
      const players = makePlayers(4);
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players }),
      );

      // Gera o erro de mínimo de atletas no step 1
      act(() => result.current.wizard.goToStep(1));
      act(() => {
        expect(result.current.wizard.validateCurrentStep()).toBe(false);
      });
      expect(result.current.wizard.validationErrors.players).toContain('pelo menos 4');

      act(() => result.current.wizard.togglePlayer('p1'));
      expect(result.current.activeSession!.selectedPlayerIds).toEqual(['p1']);
      expect(result.current.wizard.validationErrors.players).toBe('');

      act(() => result.current.wizard.togglePlayer('p1'));
      expect(result.current.activeSession!.selectedPlayerIds).toEqual([]);
    });

    it('selectAllActivePlayers ignora inativos e lesionados; clearSelectedPlayers esvazia', () => {
      const players = [
        makePlayer('ativo-1'),
        makePlayer('ativo-2'),
        makePlayer('inativo', { ativo: false }),
        makePlayer('lesionado', {
          status: { lesionado: true, limitacaoFisica: null, presencaFrequente: true },
        }),
      ];
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players }),
      );

      act(() => result.current.wizard.selectAllActivePlayers());
      expect(result.current.activeSession!.selectedPlayerIds).toEqual(['ativo-1', 'ativo-2']);

      act(() => result.current.wizard.clearSelectedPlayers());
      expect(result.current.activeSession!.selectedPlayerIds).toEqual([]);
    });

    it('useLastSelection restaura a última seleção válida do localStorage', () => {
      localStorage.setItem('vpg_last_selected_player_ids', JSON.stringify(['p1', 'p2']));
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: makePlayers(2) }),
      );
      act(() => result.current.wizard.useLastSelection());
      expect(result.current.activeSession!.selectedPlayerIds).toEqual(['p1', 'p2']);
    });

    it('useLastSelection descarta JSON corrompido e remove a chave', () => {
      localStorage.setItem('vpg_last_selected_player_ids', '{json quebrado');
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );
      act(() => result.current.wizard.useLastSelection());
      expect(result.current.activeSession!.selectedPlayerIds).toEqual([]);
      expect(localStorage.getItem('vpg_last_selected_player_ids')).toBeNull();
    });
  });

  describe('validateCurrentStep', () => {
    it('step 0 exige nome e data', () => {
      const { result } = renderHook(() =>
        useHarness({
          initialSession: makeDraftSession({ name: '   ', date: '' }),
          players: [],
        }),
      );
      act(() => {
        expect(result.current.wizard.validateCurrentStep()).toBe(false);
      });
      expect(result.current.wizard.validationErrors.name).toBeTruthy();
      expect(result.current.wizard.validationErrors.date).toBeTruthy();
    });

    it('step 0 passa com nome e data preenchidos', () => {
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );
      act(() => {
        expect(result.current.wizard.validateCurrentStep()).toBe(true);
      });
      expect(result.current.wizard.validationErrors).toEqual({});
    });

    it('step 3 rejeita jogo livre com menos de 3 times', () => {
      const session = makeDraftSession({
        selectedPlayerIds: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
        config: makeFreePlayConfig({ teamCount: 2 }),
      });
      const { result } = renderHook(() =>
        useHarness({ initialSession: session, players: makePlayers(6) }),
      );
      act(() => result.current.wizard.goToStep(3));
      act(() => {
        expect(result.current.wizard.validateCurrentStep()).toBe(false);
      });
      expect(result.current.wizard.validationErrors.teamCount).toContain('pelo menos 3 times');
    });

    it('step 3 exige o mínimo de jogadores por time', () => {
      const session = makeDraftSession({
        selectedPlayerIds: ['p1', 'p2', 'p3', 'p4'],
        config: makeFreePlayConfig({ teamCount: 3 }),
      });
      const { result } = renderHook(() =>
        useHarness({ initialSession: session, players: makePlayers(4) }),
      );
      act(() => result.current.wizard.goToStep(3));
      act(() => {
        expect(result.current.wizard.validateCurrentStep()).toBe(false);
      });
      expect(result.current.wizard.validationErrors.teamCount).toContain('pelo menos 9 jogadores');
    });
  });

  describe('rascunho (draft)', () => {
    it('persiste o draft no localStorage enquanto a sessão é draft', () => {
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );
      act(() => result.current.wizard.nextStep());

      const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.sessionDraft)!);
      expect(stored.session.id).toBe('s1');
      expect(stored.wizardStep).toBe(1);
      expect(stored.selectedDivisionIndex).toBe(0);
    });

    it('resumeDraft restaura sessão, step, divisões e navega ao wizard', () => {
      const draftTeams = [makeTeam('t1', 's1', ['p1']), makeTeam('t2', 's1', ['p2'])];
      const draft = {
        session: makeDraftSession({ name: 'Retomada' }),
        wizardStep: 5,
        bestDivisions: [makeDivision(draftTeams)],
        selectedDivisionIndex: 0,
        updatedAt: '2026-01-02T08:00:00.000Z',
      };
      const { result } = renderHook(() => useHarness({ initialSession: null, players: [] }));

      act(() => result.current.wizard.resumeDraft(draft));

      expect(result.current.activeSession!.name).toBe('Retomada');
      expect(result.current.wizard.wizardStep).toBe(5);
      expect(result.current.wizard.bestDivisions).toHaveLength(1);
      expect(result.current.page).toBe('session-wizard');
    });
  });

  describe('generateDivisions (fallback síncrono sem Worker)', () => {
    it('gera divisões, avança o step e grava o balanceSeed na config', () => {
      const players = makePlayers(6);
      const session = makeDraftSession({
        selectedPlayerIds: players.map((p) => p.id),
        config: makeFreePlayConfig({ teamCount: 2, balanceSpeed: 'fast' }),
      });
      const { result } = renderHook(() => useHarness({ initialSession: session, players }));

      expect(typeof Worker).toBe('undefined');

      act(() => result.current.wizard.generateDivisions());

      expect(result.current.wizard.bestDivisions.length).toBeGreaterThan(0);
      expect(result.current.wizard.bestDivisions[0].teams).toHaveLength(2);
      expect(result.current.wizard.selectedDivisionIndex).toBe(0);
      expect(result.current.wizard.wizardStep).toBe(1);
      expect(result.current.wizard.isGenerating).toBe(false);
      expect(result.current.wizard.progress).toBe(100);
      expect(
        (result.current.activeSession!.config as { balanceSeed?: number }).balanceSeed,
      ).toBeTypeOf('number');
    });
  });

  describe('confirmDivision', () => {
    it('free_play: ativa a sessão com quadra inicial, fila e persistência', () => {
      const players = makePlayers(6);
      const session = makeDraftSession({
        selectedPlayerIds: players.map((p) => p.id),
        config: makeFreePlayConfig({ teamCount: 3 }),
      });
      const divisionTeams = [
        makeTeam('t1', 's1', ['p1', 'p2']),
        makeTeam('t2', 's1', ['p3', 'p4']),
        makeTeam('t3', 's1', ['p5', 'p6']),
      ];
      const { result } = renderHook(() => useHarness({ initialSession: session, players }));

      act(() => result.current.wizard.setBestDivisions([makeDivision(divisionTeams)]));
      act(() => result.current.wizard.confirmDivision());

      const final = result.current.activeSession!;
      expect(final.status).toBe('active');
      expect(final.teamIds).toEqual(['t1', 't2', 't3']);
      const config = final.config as {
        initialCourtTeams: [string, string];
        initialQueue: string[];
      };
      expect(config.initialCourtTeams).toEqual(['t1', 't2']);
      expect(config.initialQueue).toEqual(['t3']);

      expect(result.current.sessions.map((s) => s.id)).toContain('s1');
      expect(result.current.teams.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
      expect(JSON.parse(localStorage.getItem('vpg_last_selected_player_ids')!)).toEqual(
        players.map((p) => p.id),
      );
      expect(localStorage.getItem(STORAGE_KEYS.sessionDraft)).toBeNull();
      expect(result.current.page).toBe('session-active');
    });

    it('tournament: marca teams_generated, agenda os jogos e avança o step', () => {
      const players = makePlayers(6);
      const session = makeDraftSession({
        type: 'tournament',
        selectedPlayerIds: players.map((p) => p.id),
        config: tournamentConfig,
      });
      const divisionTeams = [
        makeTeam('t1', 's1', ['p1', 'p2']),
        makeTeam('t2', 's1', ['p3', 'p4']),
        makeTeam('t3', 's1', ['p5', 'p6']),
      ];
      const { result } = renderHook(() => useHarness({ initialSession: session, players }));

      act(() => result.current.wizard.setBestDivisions([makeDivision(divisionTeams)]));
      act(() => result.current.wizard.confirmDivision());

      expect(result.current.activeSession!.status).toBe('teams_generated');
      // Round robin de 3 times sem final/3º lugar = 3 jogos agendados
      expect(result.current.games).toHaveLength(3);
      expect(result.current.games.every((g) => g.status === 'scheduled')).toBe(true);
      expect(result.current.games.every((g) => g.sessionId === 's1')).toBe(true);
      expect(result.current.wizard.wizardStep).toBe(1);
      expect(result.current.page).toBeNull();
    });
  });

  describe('constraints de balanceamento', () => {
    it('togglePlayerLock fixa e libera um jogador em um time', () => {
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );

      act(() => result.current.wizard.togglePlayerLock('p1', 2));
      let constraints = result.current.activeSession!.config!.balanceConstraints!;
      expect(constraints.lockedPlayerIdxs).toEqual({ p1: 2 });

      act(() => result.current.wizard.togglePlayerLock('p1', 2));
      constraints = result.current.activeSession!.config!.balanceConstraints!;
      expect(constraints.lockedPlayerIdxs).toEqual({});
    });

    it('addPairConstraint e removePairConstraint gerenciam duplas sem duplicar', () => {
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );

      act(() => result.current.wizard.addPairConstraint('p1', 'p2', 'together'));
      act(() => result.current.wizard.addPairConstraint('p2', 'p1', 'together'));
      let constraints = result.current.activeSession!.config!.balanceConstraints!;
      expect(constraints.pairsTogether).toEqual([['p1', 'p2']]);

      act(() => result.current.wizard.addPairConstraint('p3', 'p4', 'separated'));
      constraints = result.current.activeSession!.config!.balanceConstraints!;
      expect(constraints.pairsSeparated).toEqual([['p3', 'p4']]);

      act(() => result.current.wizard.removePairConstraint('p2', 'p1', 'together'));
      act(() => result.current.wizard.removePairConstraint('p3', 'p4', 'separated'));
      constraints = result.current.activeSession!.config!.balanceConstraints!;
      expect(constraints.pairsTogether).toEqual([]);
      expect(constraints.pairsSeparated).toEqual([]);
    });
  });

  describe('cancelWizard', () => {
    it('com confirmação, limpa o draft, zera a sessão e volta ao dashboard', () => {
      vi.stubGlobal(
        'confirm',
        vi.fn(() => true),
      );
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );
      expect(localStorage.getItem(STORAGE_KEYS.sessionDraft)).not.toBeNull();

      act(() => result.current.wizard.cancelWizard());

      expect(result.current.activeSession).toBeNull();
      expect(result.current.page).toBe('dashboard');
      expect(localStorage.getItem(STORAGE_KEYS.sessionDraft)).toBeNull();
    });

    it('sem confirmação, mantém tudo como está', () => {
      vi.stubGlobal(
        'confirm',
        vi.fn(() => false),
      );
      const { result } = renderHook(() =>
        useHarness({ initialSession: makeDraftSession(), players: [] }),
      );

      act(() => result.current.wizard.cancelWizard());

      expect(result.current.activeSession).not.toBeNull();
      expect(result.current.page).toBeNull();
      expect(localStorage.getItem(STORAGE_KEYS.sessionDraft)).not.toBeNull();
    });
  });
});
