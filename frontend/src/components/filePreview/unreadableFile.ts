/** A file that arrived but cannot be shown. It can still be downloaded. */
export class UnreadableFileError extends Error {
  readonly reason: "password" | "damaged";

  constructor(reason: "password" | "damaged") {
    super(`The file cannot be shown (${reason})`);
    this.name = "UnreadableFileError";
    this.reason = reason;
  }
}
