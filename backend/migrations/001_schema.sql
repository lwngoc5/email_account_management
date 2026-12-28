-- Lược đồ CSDL (báo cáo, mục 3.2.1)
CREATE DATABASE IF NOT EXISTS email_mgmt CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE email_mgmt;

CREATE TABLE admin_staff (
  staff_id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE student (
  student_id VARCHAR(20) PRIMARY KEY,
  cccd CHAR(12) NOT NULL UNIQUE,
  full_name VARCHAR(100) NOT NULL,
  academic_year VARCHAR(20) NOT NULL,
  phone VARCHAR(15) NULL,
  CONSTRAINT ck_student_cccd CHECK (cccd REGEXP '^[0-9]{12}$')
) ENGINE=InnoDB;

CREATE TABLE email_account (
  email_id INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(20) NOT NULL,
  email_address VARCHAR(100) NOT NULL UNIQUE,
  status ENUM('ACTIVE','PRESERVED','PENDING_DELETION','DELETED') NOT NULL,
  activated_at DATETIME NOT NULL,
  notice_sent_at DATETIME NULL,
  scheduled_deletion_date DATE AS (DATE(notice_sent_at + INTERVAL 30 DAY)) STORED,
  deleted_at DATETIME NULL,
  CONSTRAINT ck_email_domain CHECK (email_address LIKE '%@daihocyhanoi.edu.vn'),
  CONSTRAINT fk_email_student FOREIGN KEY (student_id)
    REFERENCES student (student_id) ON DELETE RESTRICT,
  INDEX idx_email_account_pending (status, scheduled_deletion_date)
) ENGINE=InnoDB;

CREATE TABLE decision (
  decision_id INT AUTO_INCREMENT PRIMARY KEY,
  decision_no VARCHAR(50) NOT NULL,
  issued_date DATE NOT NULL,
  pdf_path VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE import_batch (
  batch_id INT AUTO_INCREMENT PRIMARY KEY,
  process_type ENUM('CREATE','PRESERVE','REVOKE') NOT NULL,
  status ENUM('VALIDATED','CONFIRMED','NOTICE_PENDING','NOTICE_SENT','COMPLETED') NOT NULL,
  source_file_path VARCHAR(255) NOT NULL,
  decision_id INT NULL,
  uploaded_by INT NOT NULL,
  uploaded_at DATETIME NOT NULL,
  confirmed_by INT NULL,
  confirmed_at DATETIME NULL,
  CONSTRAINT ck_batch_decision CHECK (process_type <> 'PRESERVE' OR decision_id IS NOT NULL),
  CONSTRAINT fk_batch_decision FOREIGN KEY (decision_id) REFERENCES decision (decision_id) ON DELETE RESTRICT,
  CONSTRAINT fk_batch_uploader FOREIGN KEY (uploaded_by) REFERENCES admin_staff (staff_id) ON DELETE RESTRICT,
  CONSTRAINT fk_batch_confirmer FOREIGN KEY (confirmed_by) REFERENCES admin_staff (staff_id) ON DELETE RESTRICT,
  INDEX idx_batch_list (process_type, status, uploaded_at)
) ENGINE=InnoDB;

CREATE TABLE import_row (
  batch_id INT NOT NULL,
  row_no INT NOT NULL,
  student_id VARCHAR(20) NULL,
  cccd VARCHAR(20) NULL,
  full_name VARCHAR(100) NULL,
  academic_year VARCHAR(20) NULL,
  phone VARCHAR(15) NULL,
  email_address VARCHAR(100) NULL,
  result ENUM('PENDING','SUCCESS','FAILED') NOT NULL DEFAULT 'PENDING',
  fail_reason VARCHAR(255) NULL,
  PRIMARY KEY (batch_id, row_no),
  CONSTRAINT fk_row_batch FOREIGN KEY (batch_id) REFERENCES import_batch (batch_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE import_error (
  error_id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL,
  row_no INT NOT NULL,
  column_name VARCHAR(50) NULL,
  error_code VARCHAR(30) NOT NULL,
  message VARCHAR(255) NOT NULL,
  CONSTRAINT fk_error_row FOREIGN KEY (batch_id, row_no)
    REFERENCES import_row (batch_id, row_no) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE notification (
  notification_id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL,
  email_id INT NOT NULL,
  status ENUM('SENT','FAILED') NOT NULL,
  attempts INT NOT NULL DEFAULT 1,
  sent_at DATETIME NULL,
  last_error VARCHAR(255) NULL,
  UNIQUE KEY uq_notification (batch_id, email_id),
  CONSTRAINT ck_notification_attempts CHECK (attempts >= 1),
  CONSTRAINT fk_notification_batch FOREIGN KEY (batch_id) REFERENCES import_batch (batch_id) ON DELETE RESTRICT,
  CONSTRAINT fk_notification_email FOREIGN KEY (email_id) REFERENCES email_account (email_id) ON DELETE RESTRICT,
  INDEX idx_notification_status (batch_id, status)
) ENGINE=InnoDB;

CREATE TABLE job (
  job_id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NULL,
  job_type ENUM('CREATE_ACCOUNTS','PRESERVE_ACCOUNTS','SEND_NOTICES','DELETE_ACCOUNTS') NOT NULL,
  status ENUM('QUEUED','RUNNING','DONE','FAILED') NOT NULL,
  total INT NOT NULL DEFAULT 0,
  succeeded INT NOT NULL DEFAULT 0,
  failed INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  CONSTRAINT ck_job_counts CHECK (total >= 0 AND succeeded >= 0 AND failed >= 0 AND succeeded + failed <= total),
  CONSTRAINT fk_job_batch FOREIGN KEY (batch_id) REFERENCES import_batch (batch_id) ON DELETE RESTRICT,
  INDEX idx_job_queue (status, created_at)
) ENGINE=InnoDB;

CREATE TABLE work_record (
  record_id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL UNIQUE,
  archived_at DATETIME NOT NULL,
  retention_until DATE AS (DATE(archived_at + INTERVAL 5 YEAR)) STORED,
  CONSTRAINT fk_record_batch FOREIGN KEY (batch_id) REFERENCES import_batch (batch_id) ON DELETE RESTRICT,
  INDEX idx_work_record_archived (archived_at)
) ENGINE=InnoDB;

CREATE TABLE work_record_detail (
  detail_id INT AUTO_INCREMENT PRIMARY KEY,
  record_id INT NOT NULL,
  student_id VARCHAR(20) NOT NULL,
  email_id INT NULL,
  action ENUM('CREATED','PRESERVED','NOTICE_SENT','DELETED') NOT NULL,
  result ENUM('SUCCESS','FAILED') NOT NULL,
  note VARCHAR(255) NULL,
  action_at DATETIME NOT NULL,
  CONSTRAINT fk_detail_record FOREIGN KEY (record_id) REFERENCES work_record (record_id) ON DELETE RESTRICT,
  CONSTRAINT fk_detail_student FOREIGN KEY (student_id) REFERENCES student (student_id) ON DELETE RESTRICT,
  CONSTRAINT fk_detail_email FOREIGN KEY (email_id) REFERENCES email_account (email_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE audit_log (
  log_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  staff_id INT NULL,
  action VARCHAR(50) NOT NULL,
  target VARCHAR(255) NULL,
  ip_address VARCHAR(45) NOT NULL,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_audit_staff FOREIGN KEY (staff_id) REFERENCES admin_staff (staff_id) ON DELETE RESTRICT,
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB;
