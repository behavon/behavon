/** 합계가 바뀐 행 하나. Cells가 보내고 Groups가 받는 알림의 단위입니다. */
export interface RowDelta {
  readonly row: number;
  readonly sum: number;
}
