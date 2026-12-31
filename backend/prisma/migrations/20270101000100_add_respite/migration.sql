-- 安排喘息：長輩所在縣市、喘息行程的起訖時間與機構
ALTER TABLE `elders` ADD COLUMN `city` VARCHAR(10) NULL;

ALTER TABLE `appointments`
  MODIFY `type` ENUM('CLINIC_VISIT', 'HOME_VISIT', 'TRANSPORT', 'OTHER', 'RESPITE') NOT NULL,
  ADD COLUMN `ends_at` DATETIME(3) NULL,
  ADD COLUMN `resource_id` CHAR(36) NULL;

CREATE INDEX `appointments_resource_id_idx` ON `appointments`(`resource_id`);
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_resource_id_fkey` FOREIGN KEY (`resource_id`) REFERENCES `care_resources`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 只有喘息有結束時間，而且必須晚於開始
ALTER TABLE `appointments`
  ADD CONSTRAINT `appointments_ends_at_check`
  CHECK ((`type` = 'RESPITE') = (`ends_at` IS NOT NULL) AND (`ends_at` IS NULL OR `ends_at` > `starts_at`));
