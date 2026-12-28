-- Tài khoản CSDL của ứng dụng: không có quyền DELETE trên bất kỳ bảng nào
CREATE USER 'email_app'@'%' IDENTIFIED BY '<dat-bang-bien-moi-truong>';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.admin_staff TO 'email_app'@'%';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.student TO 'email_app'@'%';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.email_account TO 'email_app'@'%';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.decision TO 'email_app'@'%';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.import_batch TO 'email_app'@'%';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.import_row TO 'email_app'@'%';
GRANT SELECT, INSERT ON email_mgmt.import_error TO 'email_app'@'%';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.notification TO 'email_app'@'%';
GRANT SELECT, INSERT, UPDATE ON email_mgmt.job TO 'email_app'@'%';
GRANT SELECT, INSERT ON email_mgmt.work_record TO 'email_app'@'%';
GRANT SELECT, INSERT ON email_mgmt.work_record_detail TO 'email_app'@'%';
GRANT SELECT, INSERT ON email_mgmt.audit_log TO 'email_app'@'%';
