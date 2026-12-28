'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Giữ cho mỗi CSDL chỉ có một worker hoạt động (khóa GET_LOCK của MySQL). Worker khởi động sau sẽ chờ;
 * khi worker đang giữ khóa dừng đột ngột, MySQL tự nhả khóa và worker mới tiếp quản:
 * đưa job đang chạy dở trở lại hàng đợi rồi mới xử lý tiếp. Nhờ vậy không job nào bị hai worker chạy cùng lúc.
 * signal.stopped = true để dừng hẳn (dùng khi kiểm thử).
 */
async function runExclusive({ repos, worker, log = () => {}, onActive = async () => {}, retryMs = 5000, checkMs = 5000, signal = { stopped: false } }) {
  let waiting = false;
  while (!signal.stopped) {
    let lock = null;
    try {
      lock = await repos.acquireWorkerLock();
      if (!lock) {
        if (!waiting) log('info', { event: 'worker_waiting', reason: 'another_worker_active' });
        waiting = true;
      } else {
        waiting = false;
        await worker.recover();
        worker.start();
        log('info', { event: 'worker_active' });
        await onActive();
        while (!signal.stopped && (await lock.alive())) await sleep(checkMs);
        if (!signal.stopped) log('error', { event: 'worker_lock_lost' });
      }
    } catch (e) { log('error', { event: 'worker_error', reason: e.message }); }
    worker.stop();
    while (worker.busy) await sleep(200); // chờ job đang chạy trong tiến trình này kết thúc rồi mới xin khóa lại
    if (lock) lock.release();
    await sleep(retryMs);
  }
}
module.exports = { runExclusive };
