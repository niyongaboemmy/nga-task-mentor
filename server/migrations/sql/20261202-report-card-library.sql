-- Report Card Studio starting library. Hand-apply in EVERY tenant database, after a backup:
--   mysqldump <db> report_card_assets permissions role_permissions > backup.sql
-- Same result as migrations/20261202100000-report-card-library.js. Safe to re-run; run before deploying.
-- Only the primary school's report_card_library is used; the table exists everywhere.

-- Reference examples are assets of kind 'reference' (guarded: only when the enum lacks it).
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'report_card_assets' AND COLUMN_NAME = 'kind' AND COLUMN_TYPE LIKE '%''reference''%');
SET @sql := IF(@has = 0, 'ALTER TABLE `report_card_assets` MODIFY COLUMN `kind` ENUM(''logo'',''accreditation_logo'',''signature'',''stamp'',''reference'') NOT NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- The uploaded file name of a reference example.
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'report_card_assets' AND COLUMN_NAME = 'name');
SET @sql := IF(@has = 0, 'ALTER TABLE `report_card_assets` ADD COLUMN `name` VARCHAR(160) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

CREATE TABLE IF NOT EXISTS `report_card_library` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(120) NOT NULL,
  `description` VARCHAR(300) NULL,
  `tags` JSON NULL,
  `preset_of` VARCHAR(32) NULL,
  `orientation` ENUM('portrait','landscape') NOT NULL DEFAULT 'portrait',
  `definition` JSON NOT NULL,
  `definition_sha256` CHAR(64) NOT NULL,
  `source_template_id` INT NULL,
  `source_tenant_id` INT NULL,
  `source_school` VARCHAR(160) NULL,
  `version` INT NOT NULL DEFAULT 1,
  `created_by` INT NOT NULL,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  `deleted_at` DATETIME NULL,
  KEY `idx_rcl_live` (`deleted_at`, `updated_at`),
  KEY `idx_rcl_source` (`source_tenant_id`, `source_template_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- REPORT_CARD_LIBRARY_MANAGE, granted to the admin role.
INSERT INTO `permissions` (`key`, `category`, `description`, `created_at`, `updated_at`)
SELECT 'REPORT_CARD_LIBRARY_MANAGE', 'REPORT_CARDS', 'Publish report card templates to the shared starting library (Report Card Studio)', NOW(), NOW()
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `key` = 'REPORT_CARD_LIBRARY_MANAGE');
INSERT INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, NOW() FROM `roles` r JOIN `permissions` p ON p.`key` = 'REPORT_CARD_LIBRARY_MANAGE'
 WHERE r.`name` = 'admin'
   AND NOT EXISTS (SELECT 1 FROM `role_permissions` rp WHERE rp.`role_id` = r.`id` AND rp.`permission_id` = p.`id`);
