export class WorkerApiError extends Error {
  status: number;
  private _detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'WorkerApiError';
    this.status = status;
    this._detail = detail;
  }

  get detail(): string {
    return this._detail;
  }

  set detail(val: string) {
    this._detail = val;
    this.message = val;
  }
}
