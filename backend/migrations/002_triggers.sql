-- Hồ sơ công việc chỉ đọc (DR-03): chặn UPDATE và DELETE
CREATE TRIGGER trg_work_record_no_update BEFORE UPDATE ON work_record
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'work_record la chi doc';
CREATE TRIGGER trg_work_record_no_delete BEFORE DELETE ON work_record
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'work_record la chi doc';
CREATE TRIGGER trg_work_detail_no_update BEFORE UPDATE ON work_record_detail
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'work_record_detail la chi doc';
CREATE TRIGGER trg_work_detail_no_delete BEFORE DELETE ON work_record_detail
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'work_record_detail la chi doc';
