-- Report card controls. Hand-apply in EVERY tenant database, after a backup:
--   mysqldump <db> report_cards > backup.sql
-- Same result as migrations/20261218100000-report-card-controls.js. Safe to re-run; run before deploying.

DROP PROCEDURE IF EXISTS rcc_add_col;
DELIMITER //
CREATE PROCEDURE rcc_add_col(IN col VARCHAR(64), IN spec VARCHAR(255))
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'report_cards' AND COLUMN_NAME = col) THEN
    SET @sql := CONCAT('ALTER TABLE `report_cards` ADD COLUMN `', col, '` ', spec);
    PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
  END IF;
END//
DELIMITER ;

CALL rcc_add_col('grade_id', 'INT NULL');
CALL rcc_add_col('view_hold', 'TINYINT(1) NOT NULL DEFAULT 0');
CALL rcc_add_col('download_hold', 'TINYINT(1) NOT NULL DEFAULT 0');
CALL rcc_add_col('print_hold', 'TINYINT(1) NOT NULL DEFAULT 0');
CALL rcc_add_col('approval_hold', 'TINYINT(1) NOT NULL DEFAULT 0');
CALL rcc_add_col('hold_reason', 'VARCHAR(500) NULL');
CALL rcc_add_col('approval_hold_reason', 'VARCHAR(500) NULL');
CALL rcc_add_col('hold_by', 'INT NULL');
CALL rcc_add_col('hold_at', 'DATETIME NULL');
DROP PROCEDURE rcc_add_col;

CREATE TABLE IF NOT EXISTS `report_card_scope_settings` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `scope` ENUM('grade','class_group') NOT NULL,
  `scope_id` INT NOT NULL,
  `term` VARCHAR(50) NOT NULL,
  `academic_year` VARCHAR(20) NOT NULL,
  `complete_marks_only` TINYINT(1) NULL,
  `audience_student` TINYINT(1) NULL,
  `audience_parent` TINYINT(1) NULL,
  `audience_teacher` TINYINT(1) NULL,
  `student_download` TINYINT(1) NULL,
  `updated_by` INT NULL,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_rcss_scope_period` (`scope`, `scope_id`, `term`, `academic_year`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_control_events` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `report_card_id` INT NULL,
  `student_id` INT NULL,
  `scope` VARCHAR(16) NOT NULL,
  `scope_id` INT NULL,
  `class_group_id` INT NULL,
  `term` VARCHAR(50) NULL,
  `academic_year` VARCHAR(20) NULL,
  `field` VARCHAR(40) NOT NULL,
  `old_value` VARCHAR(60) NULL,
  `new_value` VARCHAR(60) NULL,
  `reason` VARCHAR(500) NULL,
  `actor_id` INT NULL,
  `actor_name` VARCHAR(160) NULL,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  KEY `idx_rcce_period_class` (`term`, `academic_year`, `class_group_id`, `created_at`),
  KEY `idx_rcce_card` (`report_card_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
