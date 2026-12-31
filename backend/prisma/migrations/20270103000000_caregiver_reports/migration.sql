-- 居服員回報異常：存成一則日誌，家屬確認後填入處理人與時間
ALTER TABLE `care_logs`
  MODIFY `type` ENUM('MEAL', 'MEDICATION', 'ACTIVITY', 'HYGIENE', 'CONDITION', 'HANDOVER', 'OTHER', 'INCIDENT') NOT NULL,
  ADD COLUMN `handled_at` DATETIME(3) NULL,
  ADD COLUMN `handled_by_id` CHAR(36) NULL;
CREATE INDEX `care_logs_family_id_handled_by_id_idx` ON `care_logs`(`family_id`, `handled_by_id`);
CREATE INDEX `care_logs_family_id_type_handled_at_idx` ON `care_logs`(`family_id`, `type`, `handled_at`);
ALTER TABLE `care_logs` ADD CONSTRAINT `care_logs_family_id_handled_by_id_fkey`
  FOREIGN KEY (`family_id`, `handled_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- 回報耗材快沒了，補貨或修改存量後清除
ALTER TABLE `care_supplies` ADD COLUMN `low_reported_at` DATETIME(3) NULL;
