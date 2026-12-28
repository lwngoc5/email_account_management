'use strict';
const { baseLocalPart, generateAddress } = require('../src/util/vn');
const { computeDeletionDate, computeRetentionUntil } = require('../src/util/dates');

describe('sinh địa chỉ email (FR-03)', () => {
  test('theo quy ước tên.chữ-cái-đầu-họ-đệm + năm', () => {
    expect(baseLocalPart('Nguyễn Văn A', '2024-2030')).toBe('a.nv24');
    expect(baseLocalPart('Trần Thị B', '2024-2030')).toBe('b.tt24');
    expect(baseLocalPart('Đặng Thu Lan', '2023-2029')).toBe('lan.dt23');
  });
  test('TC-06 hai sinh viên cùng họ tên cho địa chỉ khác nhau', async () => {
    const taken = new Set();
    const isTaken = async (a) => taken.has(a);
    const a = await generateAddress('Nguyễn Văn A', '2024-2030', isTaken); taken.add(a);
    const b = await generateAddress('Nguyễn Văn A', '2024-2030', isTaken);
    expect(a).toBe('a.nv24@daihocyhanoi.edu.vn');
    expect(b).toBe('a.nv242@daihocyhanoi.edu.vn');
  });
  test('tên rỗng không sinh được địa chỉ', async () => { expect(await generateAddress('', '2024', async () => false)).toBeNull(); });
});

describe('quy tắc ngày (SR-F04, DR-04)', () => {
  test('TC-11 gửi PL.01 lúc 06:30 ngày 01/12/2026 giờ Việt Nam -> ngày xóa 31/12/2026', () => { expect(computeDeletionDate(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12-31'); });
  test('TC-11 biên 29/30/31 ngày', () => {
    const due = computeDeletionDate(new Date('2026-12-01T09:00:00Z'));
    expect('2026-12-30' >= due).toBe(false); // ngày thứ 29: chưa đến hạn
    expect('2026-12-31' >= due).toBe(true); // ngày thứ 30: đến hạn
    expect('2027-01-01' >= due).toBe(true);
  });
  test('TC-13 hạn lưu 5 năm', () => { expect(computeRetentionUntil(new Date('2026-12-01T09:00:00Z'))).toBe('2031-12-01'); });
});
