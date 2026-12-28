/** 渡した処理を、前の処理が完了または失敗した後に開始する関数を返す。処理の失敗は、その処理の Promise だけに返す。 */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();

  return function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = tail.then(job);
    tail = run.catch(() => undefined);
    return run;
  };
}
