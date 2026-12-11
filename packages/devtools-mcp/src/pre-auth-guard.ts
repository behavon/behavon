import type { Socket } from "node:net";

/**
 * Counts the bytes a socket sends before authentication and calls `onExceeded` once the total passes
 * `limit`, without waiting for a frame to complete (REVIEW-174). Returns a function that stops counting.
 */
export function guardPreAuthBytes(socket: Socket, limit: number, onExceeded: () => void): () => void {
  const base = socket.bytesRead;
  let done = false;
  const stop = (): void => {
    if (done) return;
    done = true;
    socket.off("data", onData);
  };
  const onData = (): void => {
    if (done || socket.bytesRead - base <= limit) return;
    stop();
    onExceeded();
  };
  socket.on("data", onData);
  return stop;
}
