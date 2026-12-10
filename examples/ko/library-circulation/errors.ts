export class LibraryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LibraryError";
  }
}

export class BorrowLimitExceededError extends LibraryError {
  constructor(readonly memberId: string, readonly limit: number) {
    super(`회원 ${memberId}의 대출 한도(${limit}권)를 초과했습니다`);
    this.name = "BorrowLimitExceededError";
  }
}
