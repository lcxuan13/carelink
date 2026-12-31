-- 異常與需立即處理的數值：家屬可以寫下怎麼處理，讓下一個人看得到
ALTER TABLE `care_logs` ADD COLUMN `handled_note` VARCHAR(200) NULL;
ALTER TABLE `health_records` ADD COLUMN `handled_note` VARCHAR(200) NULL;

-- 任務可以標示沒有做，並留下說明
ALTER TABLE `care_tasks`
  MODIFY `status` ENUM('PENDING', 'DONE', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
  ADD COLUMN `note` VARCHAR(200) NULL;
