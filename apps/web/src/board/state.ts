// Client-side board state. Server events and local optimistic changes both
// go through this reducer.
//
// Conflict rule: every card carries a version that the server increments on
// each change. An incoming card replaces the local one only if its version is
// newer, so late or duplicated events (our own echoes included) can't roll
// the board back.
import type { Board, BoardEvent, Card, Column, PresenceUser } from "@flowboard/shared";

export interface BoardState {
  board: Board | null;
  presence: PresenceUser[];
}

export type BoardAction =
  | { type: "loaded"; board: Board }
  | { type: "event"; event: BoardEvent }
  | { type: "cardSaved"; card: Card } // response to our own request
  | { type: "cardMovedLocally"; cardId: string; columnId: string; position: string }
  | { type: "cardPatchedLocally"; cardId: string; patch: Partial<Card> }
  | { type: "columnMovedLocally"; columnId: string; position: string };

export const initialState: BoardState = { board: null, presence: [] };

const byPosition = <T extends { position: string; id: string }>(a: T, b: T) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1;

export const sortedColumns = (board: Board): Column[] => [...board.columns].sort(byPosition);

export const cardsIn = (board: Board, columnId: string): Card[] =>
  board.cards.filter((c) => c.columnId === columnId).sort(byPosition);

function upsertCard(board: Board, card: Card, force = false): Board {
  const existing = board.cards.find((c) => c.id === card.id);
  if (existing && !force && card.version <= existing.version) return board;
  if (!board.columns.some((c) => c.id === card.columnId)) return board;
  return {
    ...board,
    cards: existing ? board.cards.map((c) => (c.id === card.id ? card : c)) : [...board.cards, card],
  };
}

function apply(board: Board, event: BoardEvent): Board {
  switch (event.type) {
    case "board.updated":
      return { ...board, title: event.board.title, description: event.board.description };
    case "column.upserted": {
      const exists = board.columns.some((c) => c.id === event.column.id);
      return {
        ...board,
        columns: exists
          ? board.columns.map((c) => (c.id === event.column.id ? event.column : c))
          : [...board.columns, event.column],
      };
    }
    case "column.deleted":
      return {
        ...board,
        columns: board.columns.filter((c) => c.id !== event.columnId),
        cards: board.cards.filter((c) => c.columnId !== event.columnId),
      };
    case "card.upserted":
      return upsertCard(board, event.card);
    case "card.deleted":
      return { ...board, cards: board.cards.filter((c) => c.id !== event.cardId) };
    case "comment.created":
      // Comments don't bump the card version, so count them here.
      return {
        ...board,
        cards: board.cards.map((c) =>
          c.id === event.comment.cardId ? { ...c, commentCount: c.commentCount + 1 } : c,
        ),
      };
    case "member.upserted": {
      const exists = board.members.some((m) => m.id === event.member.id);
      return {
        ...board,
        members: exists
          ? board.members.map((m) => (m.id === event.member.id ? event.member : m))
          : [...board.members, event.member],
      };
    }
    case "member.removed":
      return { ...board, members: board.members.filter((m) => m.id !== event.userId) };
    default:
      return board;
  }
}

export function boardReducer(state: BoardState, action: BoardAction): BoardState {
  if (action.type === "loaded") return { ...state, board: action.board };
  if (action.type === "event" && action.event.type === "presence") {
    return { ...state, presence: action.event.users };
  }
  const board = state.board;
  if (!board) return state;
  switch (action.type) {
    case "event":
      return { ...state, board: apply(board, action.event) };
    case "cardSaved":
      return { ...state, board: upsertCard(board, action.card) };
    case "cardMovedLocally":
      return {
        ...state,
        board: {
          ...board,
          cards: board.cards.map((c) =>
            c.id === action.cardId ? { ...c, columnId: action.columnId, position: action.position } : c,
          ),
        },
      };
    case "cardPatchedLocally":
      return {
        ...state,
        board: {
          ...board,
          cards: board.cards.map((c) => (c.id === action.cardId ? { ...c, ...action.patch } : c)),
        },
      };
    case "columnMovedLocally":
      return {
        ...state,
        board: {
          ...board,
          columns: board.columns.map((c) =>
            c.id === action.columnId ? { ...c, position: action.position } : c,
          ),
        },
      };
  }
}
