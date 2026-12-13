import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, ServerEnvelope } from "@flowboard/shared";
import { clientId } from "../lib/api";

export type SocketStatus = "connecting" | "live" | "offline";

interface Handlers {
  onEnvelope: (env: ServerEnvelope) => void;
  /** Called on every (re)connect: the board may have changed while we were away. */
  onOpen: () => void;
  onRevoked: () => void;
}

/** Keeps a WebSocket to the board open, reconnecting with exponential backoff. */
export function useBoardSocket(boardId: string, enabled: boolean, handlers: Handlers) {
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const socketRef = useRef<WebSocket | null>(null);

  const send = useCallback((msg: ClientMessage) => {
    const ws = socketRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${location.host}/api/boards/${boardId}/live?clientId=${clientId}`;

    const connect = () => {
      setStatus(attempt === 0 ? "connecting" : "offline");
      const ws = new WebSocket(url);
      socketRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        setStatus("live");
        handlersRef.current.onOpen();
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data as string) as ServerEnvelope | { type: "pong" };
        if ("event" in msg) handlersRef.current.onEnvelope(msg);
      };
      ws.onclose = (e) => {
        if (socketRef.current === ws) socketRef.current = null;
        if (stopped) return;
        if (e.code === 4403) return handlersRef.current.onRevoked();
        setStatus("offline");
        const delay = Math.min(10_000, 500 * 2 ** attempt++) * (0.75 + Math.random() / 2);
        retryTimer = setTimeout(connect, delay);
      };
    };
    connect();

    // Keeps idle connections alive through proxies with short timeouts.
    const ping = setInterval(() => send({ type: "ping" }), 25_000);
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearInterval(ping);
      socketRef.current?.close(1000);
      socketRef.current = null;
    };
  }, [boardId, enabled, send]);

  return { status, send };
}
