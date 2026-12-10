export class LibraryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LibraryError";
  }
}

export class BorrowLimitExceededError extends LibraryError {
  constructor(readonly memberId: string, readonly limit: number) {
    super(`Member ${memberId} exceeded the borrow limit (${limit})`);
    this.name = "BorrowLimitExceededError";
  }
}
