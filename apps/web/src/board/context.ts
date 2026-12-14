import { createContext, useContext, type Dispatch } from "react";
import type { Board, Card, ClientMessage, Comment, PresenceUser, User } from "@flowboard/shared";
import type { BoardAction } from "./state";

export interface BoardCtx {
  board: Board;
  me: User;
  canEdit: boolean;
  presence: PresenceUser[];
  dispatch: Dispatch<BoardAction>;
  send: (msg: ClientMessage) => void;
  openCard: (card: Card) => void;
  /** Subscribe to live comments (used by the open card dialog). */
  onComment: (fn: (c: Comment) => void) => () => void;
  reload: () => Promise<void>;
  toggleReaction: (card: Card, emoji: string) => void;
}

export const BoardContext = createContext<BoardCtx | null>(null);

export function useBoard() {
  const ctx = useContext(BoardContext);
  if (!ctx) throw new Error("useBoard outside BoardContext");
  return ctx;
}

/** Other people currently editing a card. */
export function useEditors(cardId: string) {
  const { presence, me } = useBoard();
  return presence.filter((p) => p.editingCardId === cardId && p.id !== me.id);
}
