-- 服藥結果、實際服用時間，以及藥品從哪一劑開始記錄
ALTER TABLE `medication_logs`
  ADD COLUMN `result` ENUM('TAKEN', 'REFUSED', 'HELD', 'NOT_TAKEN') NOT NULL DEFAULT 'TAKEN',
  ADD COLUMN `reason` VARCHAR(200) NULL,
  ADD COLUMN `taken_at` DATETIME(3) NULL,
  ADD CONSTRAINT `medication_logs_taken_at_check` CHECK (`result` = 'TAKEN' OR `taken_at` IS NULL);

-- 既有藥品沿用原本的規則：加入系統之前的時間不列入。start_date 是台北日期，換成 UTC 要減 8 小時
ALTER TABLE `medications` ADD COLUMN `first_dose_at` DATETIME(3) NULL;
UPDATE `medications` SET `first_dose_at` = GREATEST(`created_at`, CAST(`start_date` AS DATETIME(3)) - INTERVAL 8 HOUR);
ALTER TABLE `medications` MODIFY `first_dose_at` DATETIME(3) NOT NULL;

-- 「需立即處理」：標準由家屬依醫師交代填寫，沒有預設值
ALTER TABLE `health_records`
  ADD COLUMN `is_urgent` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `handled_at` DATETIME(3) NULL,
  ADD COLUMN `handled_by_id` CHAR(36) NULL;
CREATE INDEX `health_records_family_id_handled_by_id_idx` ON `health_records`(`family_id`, `handled_by_id`);
CREATE INDEX `health_records_family_id_is_urgent_handled_at_idx` ON `health_records`(`family_id`, `is_urgent`, `handled_at`);
ALTER TABLE `health_records` ADD CONSTRAINT `health_records_family_id_handled_by_id_fkey`
  FOREIGN KEY (`family_id`, `handled_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE `health_alert_rules` (
  `id` CHAR(36) NOT NULL,
  `family_id` CHAR(36) NOT NULL,
  `elder_id` CHAR(36) NOT NULL,
  `type` ENUM('BLOOD_PRESSURE', 'BLOOD_SUGAR', 'HEART_RATE', 'TEMPERATURE', 'WEIGHT', 'BLOOD_OXYGEN') NOT NULL,
  `low` DECIMAL(6, 2) NULL,
  `high` DECIMAL(6, 2) NULL,
  `secondary_low` DECIMAL(6, 2) NULL,
  `secondary_high` DECIMAL(6, 2) NULL,
  `ordered_by` VARCHAR(50) NOT NULL,
  `updated_by_id` CHAR(36) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,

  UNIQUE INDEX `health_alert_rules_elder_id_type_key`(`elder_id`, `type`),
  INDEX `health_alert_rules_family_id_elder_id_idx`(`family_id`, `elder_id`),
  INDEX `health_alert_rules_family_id_updated_by_id_idx`(`family_id`, `updated_by_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `health_alert_rules` ADD CONSTRAINT `health_alert_rules_family_id_elder_id_fkey`
  FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `health_alert_rules` ADD CONSTRAINT `health_alert_rules_family_id_updated_by_id_fkey`
  FOREIGN KEY (`family_id`, `updated_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;
