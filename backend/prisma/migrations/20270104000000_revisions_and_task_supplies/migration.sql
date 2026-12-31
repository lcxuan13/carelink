-- 採買任務可連結耗材；restocked 是完成時加入存量的數量，改回未完成時用來扣回
ALTER TABLE `care_tasks`
  ADD COLUMN `supply_id` CHAR(36) NULL,
  ADD COLUMN `restocked` INT NULL,
  ADD CONSTRAINT `care_tasks_restocked_check` CHECK (`restocked` IS NULL OR (`restocked` > 0 AND `status` = 'DONE'));
CREATE INDEX `care_tasks_supply_id_idx` ON `care_tasks`(`supply_id`);
ALTER TABLE `care_tasks` ADD CONSTRAINT `care_tasks_supply_id_fkey`
  FOREIGN KEY (`supply_id`) REFERENCES `care_supplies`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 藥品與健康數值的修改紀錄，保留修改前的內容
CREATE TABLE `record_revisions` (
  `id` CHAR(36) NOT NULL,
  `family_id` CHAR(36) NOT NULL,
  `elder_id` CHAR(36) NOT NULL,
  `medication_id` CHAR(36) NULL,
  `health_record_id` CHAR(36) NULL,
  `action` ENUM('UPDATE', 'RESUME') NOT NULL DEFAULT 'UPDATE',
  `before` JSON NOT NULL,
  `effective_from` DATETIME(3) NOT NULL,
  `changed_by_id` CHAR(36) NOT NULL,
  `changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `record_revisions_medication_id_idx`(`medication_id`),
  INDEX `record_revisions_health_record_id_idx`(`health_record_id`),
  INDEX `record_revisions_family_id_elder_id_idx`(`family_id`, `elder_id`),
  INDEX `record_revisions_family_id_changed_by_id_idx`(`family_id`, `changed_by_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `record_revisions` ADD CONSTRAINT `record_revisions_medication_id_fkey`
  FOREIGN KEY (`medication_id`) REFERENCES `medications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `record_revisions` ADD CONSTRAINT `record_revisions_health_record_id_fkey`
  FOREIGN KEY (`health_record_id`) REFERENCES `health_records`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `record_revisions` ADD CONSTRAINT `record_revisions_family_id_elder_id_fkey`
  FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `record_revisions` ADD CONSTRAINT `record_revisions_family_id_changed_by_id_fkey`
  FOREIGN KEY (`family_id`, `changed_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;
