-- Report Card Studio (plan §5, §11.4). Hand-apply in EVERY tenant database, after a backup:
--   mysqldump <db> report_cards report_card_snapshots report_card_assessments subject_assessment_mappings permissions role_permissions > backup.sql
-- Same result as migrations/20261201100000-report-card-studio.js. Safe to re-run; run before deploying.

CREATE TABLE IF NOT EXISTS `report_card_templates` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(120) NOT NULL,
  `preset_of` VARCHAR(32) NULL,
  `status` ENUM('draft','active','archived') NOT NULL DEFAULT 'draft',
  `current_version_id` INT NULL,
  `draft_definition` JSON NULL,
  `draft_etag` CHAR(32) NULL,
  `draft_updated_by` INT NULL,
  `draft_updated_at` DATETIME NULL,
  `created_by` INT NOT NULL,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  `deleted_at` DATETIME NULL,
  KEY `idx_rct_name` (`name`, `deleted_at`),
  KEY `idx_rct_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_template_versions` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `template_id` INT NOT NULL,
  `version` INT NOT NULL,
  `definition` JSON NOT NULL,
  `definition_sha256` CHAR(64) NOT NULL,
  `engine_version` VARCHAR(16) NOT NULL,
  `note` VARCHAR(240) NULL,
  `published_by` INT NOT NULL,
  `published_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_rctv` (`template_id`, `version`),
  CONSTRAINT `fk_rctv_template` FOREIGN KEY (`template_id`) REFERENCES `report_card_templates` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- scope_id 0 = the tenant scope (a NULL would never collide in the unique key).
CREATE TABLE IF NOT EXISTS `report_card_template_bindings` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `template_id` INT NOT NULL,
  `scope` ENUM('tenant','program','grade','class_group') NOT NULL,
  `scope_id` INT NOT NULL DEFAULT 0,
  `card_kind` ENUM('termly','annual','any') NOT NULL DEFAULT 'any',
  `created_by` INT NULL,
  `created_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_binding` (`scope`, `scope_id`, `card_kind`),
  KEY `idx_binding_template` (`template_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_brand` (
  `id` TINYINT PRIMARY KEY DEFAULT 1,
  `theme` JSON NOT NULL,
  `etag` CHAR(32) NULL,
  `updated_by` INT NULL,
  `updated_at` DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_assets` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `kind` ENUM('logo','accreditation_logo','signature','stamp') NOT NULL,
  `role` VARCHAR(32) NULL,
  `file_key` VARCHAR(255) NOT NULL,
  `mime` VARCHAR(40) NOT NULL,
  `width` INT NULL,
  `height` INT NULL,
  `bytes` INT NULL,
  `sha256` CHAR(64) NOT NULL,
  `created_by` INT NOT NULL,
  `created_at` DATETIME NOT NULL,
  `deleted_at` DATETIME NULL,
  KEY `idx_rca_sha` (`sha256`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_subject_comments` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `report_card_id` INT NOT NULL,
  `subject_id` INT NOT NULL,
  `comment` TEXT NOT NULL,
  `source` ENUM('teacher','ai_draft') NOT NULL DEFAULT 'teacher',
  `author_id` INT NOT NULL,
  `approved_by` INT NULL,
  `approved_at` DATETIME NULL,
  `updated_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_rcsc` (`report_card_id`, `subject_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- subject_id 0 = a card-level value (conduct, term comment, custom field).
CREATE TABLE IF NOT EXISTS `report_card_inputs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `report_card_id` INT NOT NULL,
  `input_key` VARCHAR(48) NOT NULL,
  `subject_id` INT NOT NULL DEFAULT 0,
  `value` JSON NOT NULL,
  `source` ENUM('teacher','ai_draft','import','sync') NOT NULL DEFAULT 'teacher',
  `entered_by` INT NOT NULL,
  `approved_by` INT NULL,
  `updated_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_rci` (`report_card_id`, `input_key`, `subject_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_input_overrides` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `report_card_id` INT NOT NULL,
  `requirement_key` VARCHAR(64) NOT NULL,
  `reason` VARCHAR(240) NOT NULL,
  `created_by` INT NOT NULL,
  `created_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_rcio` (`report_card_id`, `requirement_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_cycle_responsibilities` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `cycle_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `role` VARCHAR(24) NOT NULL,
  `subject_id` INT NOT NULL DEFAULT 0,
  `updated_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_rcr` (`cycle_id`, `user_id`, `role`, `subject_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_template_audit` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `actor_id` INT NULL,
  `actor_name` VARCHAR(160) NULL,
  `entity` VARCHAR(32) NOT NULL,
  `entity_id` INT NULL,
  `template_id` INT NULL,
  `version` INT NULL,
  `action` VARCHAR(40) NOT NULL,
  `summary` VARCHAR(500) NOT NULL,
  `details` JSON NULL,
  `created_at` DATETIME NOT NULL,
  KEY `idx_rcta_template` (`template_id`, `created_at`),
  KEY `idx_rcta_entity` (`entity`, `entity_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `report_card_notifications` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `kind` VARCHAR(48) NOT NULL,
  `group_key` VARCHAR(160) NOT NULL,
  `severity` VARCHAR(12) NOT NULL DEFAULT 'info',
  `title` VARCHAR(200) NOT NULL,
  `message` VARCHAR(500) NOT NULL,
  `link` VARCHAR(300) NULL,
  `data` JSON NULL,
  `deliver_after` DATETIME NULL,
  `read_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  UNIQUE KEY `uq_rcn_group` (`user_id`, `group_key`),
  KEY `idx_rcn_user` (`user_id`, `read_at`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- report_cards: the decision (class teacher proposes in report_card_inputs; the reviewer's approval lands here).
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'report_cards' AND COLUMN_NAME = 'decision');
SET @sql := IF(@has = 0, 'ALTER TABLE `report_cards` ADD COLUMN `decision` VARCHAR(64) NULL, ADD COLUMN `decision_by` INT NULL, ADD COLUMN `decision_at` DATETIME NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- report_card_snapshots: which template version made it, and its public verification code.
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'report_card_snapshots' AND COLUMN_NAME = 'template_version_id');
SET @sql := IF(@has = 0, 'ALTER TABLE `report_card_snapshots` ADD COLUMN `template_version_id` INT NULL, ADD COLUMN `verification_code` VARCHAR(48) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @has := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'report_card_snapshots' AND INDEX_NAME = 'uq_verification_code');
SET @sql := IF(@has = 0, 'ALTER TABLE `report_card_snapshots` ADD UNIQUE KEY `uq_verification_code` (`verification_code`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- Categories become data, not an enum (every stored value stays valid).
ALTER TABLE `report_card_assessments` MODIFY COLUMN `category` VARCHAR(16) NOT NULL;
ALTER TABLE `subject_assessment_mappings` MODIFY COLUMN `category` VARCHAR(16) NOT NULL;

-- REPORT_CARD_TEMPLATES_MANAGE, granted to the admin role.
INSERT INTO `permissions` (`key`, `category`, `description`, `created_at`, `updated_at`)
SELECT 'REPORT_CARD_TEMPLATES_MANAGE', 'REPORT_CARDS', 'Design, publish and bind report card templates (Report Card Studio)', NOW(), NOW()
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `key` = 'REPORT_CARD_TEMPLATES_MANAGE');
INSERT INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, NOW() FROM `roles` r JOIN `permissions` p ON p.`key` = 'REPORT_CARD_TEMPLATES_MANAGE'
 WHERE r.`name` = 'admin'
   AND NOT EXISTS (SELECT 1 FROM `role_permissions` rp WHERE rp.`role_id` = r.`id` AND rp.`permission_id` = p.`id`);

-- After this file: run the conversion once per tenant (School card v1 + brand row + tenant binding):
--   cd server && npx ts-node src/scripts/convertReportCardScheme.ts --dry-run   (then without --dry-run)
