import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";
import { LibraryError } from "./errors";
import type { HistoryRecorder } from "./history";

export interface ReservationState {
  readonly assignedMemberId: string | null;
  readonly queue: readonly string[];
}

export interface ReservationView {
  readonly bookId: string;
  readonly assignedMemberId: string | null;
  readonly queue: readonly string[];
}

export type ReservationCancelResult =
  | { readonly kind: "reassigned"; readonly nextMemberId: string }
  | { readonly kind: "released"; readonly nextMemberId: null }
  | { readonly kind: "dequeued"; readonly nextMemberId: null };

export interface ReservationPort {
  view: SnapshotRootId<ReservationView>;
  enqueue: Signal<[memberId: string]>;
  assignNext: Signal<[onResult: (assignedMemberId: string | null) => void]>;
  cancel: Signal<[memberId: string, onResult: (result: ReservationCancelResult) => void]>;
  claim: Signal<[memberId: string]>;
  restore: Signal<[state: ReservationState]>;
}

const reservationPort = Behavon.createPort<ReservationPort>({
  view: Behavon.SnapshotType(),
  enqueue: Behavon.SignalType(),
  assignNext: Behavon.SignalType(),
  cancel: Behavon.SignalType(),
  claim: Behavon.SignalType(),
  restore: Behavon.SignalType(),
});

const states = Behavon.createId({
  reservation: Behavon.StateType<ReservationState>(),
});

const INITIAL_RESERVATION: ReservationState = {
  assignedMemberId: null,
  queue: [],
};

export interface ReservationInput {
  readonly bookId: string;
  readonly recorder?: HistoryRecorder;
}

/**
 * 도서 한 권의 예약 대기열과 예약 배정을 관리합니다.
 * 대기열이 비어 있을 때 `assignNext`를 불러도 상태를 바꾸지 않으므로 History에도 기록되지 않습니다.
 */
export const ReservationModel: Model<ReservationInput, number, ReservationPort> = (input) => {
  const { bookId, recorder } = input;
  const viewId = Behavon.useExport(reservationPort, "view");
  const [reservation] = Behavon.useLabelState(states.reservation, INITIAL_RESERVATION);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      bookId,
      assignedMemberId: reservation.assignedMemberId,
      queue: reservation.queue,
    });
  }, [bookId, publish, reservation]);

  const restore = Behavon.useCallback((next: ReservationState) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.reservation]);
    Behavon.transaction.run(txId, ({ set }) => set(states.reservation, next));
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(reservationPort, "restore", restore);
  Behavon.useExport(reservationPort, "restore");

  const recordChange = Behavon.useCallback((before: ReservationState, after: ReservationState) => {
    recorder?.record({
      target: `reservation:${bookId}`,
      undo: () => restore(before),
      redo: () => restore(after),
    });
  }, [bookId, recorder, restore]);

  const enqueue = Behavon.useCallback((memberId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.reservation]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.reservation);
      if (current.assignedMemberId === memberId || current.queue.includes(memberId)) {
        throw new LibraryError(`회원 ${memberId}는 이미 도서 ${bookId}를 예약했습니다`);
      }
      const next: ReservationState = {
        assignedMemberId: current.assignedMemberId,
        queue: [...current.queue, memberId],
      };
      set(states.reservation, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [bookId, recordChange]);
  Behavon.useSignal(reservationPort, "enqueue", enqueue);
  Behavon.useExport(reservationPort, "enqueue");

  const assignNext = Behavon.useCallback((onResult: (assignedMemberId: string | null) => void) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.reservation]);
    const assigned = Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.reservation);
      if (current.assignedMemberId !== null) {
        throw new LibraryError(`도서 ${bookId}는 이미 예약 배정되어 있습니다`);
      }
      if (current.queue.length === 0) return null;
      const [nextMemberId, ...rest] = current.queue;
      const next: ReservationState = {
        assignedMemberId: nextMemberId,
        queue: rest,
      };
      set(states.reservation, next);
      recordChange(current, next);
      return nextMemberId;
    });
    Behavon.transaction.commit(txId);
    onResult(assigned);
  }, [bookId, recordChange]);
  Behavon.useSignal(reservationPort, "assignNext", assignNext);
  Behavon.useExport(reservationPort, "assignNext");

  const cancel = Behavon.useCallback((memberId: string, onResult: (result: ReservationCancelResult) => void) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.reservation]);
    const result = Behavon.transaction.run(txId, ({ get, set }): ReservationCancelResult => {
      const current = get(states.reservation);
      if (current.assignedMemberId === memberId) {
        if (current.queue.length > 0) {
          const [nextMemberId, ...rest] = current.queue;
          const next: ReservationState = { assignedMemberId: nextMemberId, queue: rest };
          set(states.reservation, next);
          recordChange(current, next);
          return { kind: "reassigned", nextMemberId };
        }
        const next: ReservationState = { assignedMemberId: null, queue: [] };
        set(states.reservation, next);
        recordChange(current, next);
        return { kind: "released", nextMemberId: null };
      }
      if (current.queue.includes(memberId)) {
        const next: ReservationState = {
          assignedMemberId: current.assignedMemberId,
          queue: current.queue.filter((item) => item !== memberId),
        };
        set(states.reservation, next);
        recordChange(current, next);
        return { kind: "dequeued", nextMemberId: null };
      }
      throw new LibraryError(`회원 ${memberId}의 도서 ${bookId} 예약이 없습니다`);
    });
    Behavon.transaction.commit(txId);
    onResult(result);
  }, [bookId, recordChange]);
  Behavon.useSignal(reservationPort, "cancel", cancel);
  Behavon.useExport(reservationPort, "cancel");

  const claim = Behavon.useCallback((memberId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.reservation]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.reservation);
      if (current.assignedMemberId !== memberId) {
        throw new LibraryError(`도서 ${bookId}는 회원 ${memberId}에게 예약 배정되어 있지 않습니다`);
      }
      const next: ReservationState = {
        assignedMemberId: null,
        queue: current.queue,
      };
      set(states.reservation, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [bookId, recordChange]);
  Behavon.useSignal(reservationPort, "claim", claim);
  Behavon.useExport(reservationPort, "claim");

  return reservation.queue.length;
};
