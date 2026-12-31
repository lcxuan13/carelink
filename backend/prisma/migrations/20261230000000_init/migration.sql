-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `password_hash` VARCHAR(100) NOT NULL,
    `display_name` VARCHAR(50) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sessions_token_hash_key`(`token_hash`),
    INDEX `sessions_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `families` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(50) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `family_members` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `role` ENUM('PRIMARY', 'MEMBER', 'CAREGIVER') NOT NULL,
    `relationship` VARCHAR(30) NULL,
    `status` ENUM('ACTIVE', 'REMOVED') NOT NULL DEFAULT 'ACTIVE',
    `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `family_members_user_id_idx`(`user_id`),
    UNIQUE INDEX `family_members_family_id_user_id_key`(`family_id`, `user_id`),
    UNIQUE INDEX `family_members_family_id_id_key`(`family_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `family_invitations` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `invited_by_id` CHAR(36) NOT NULL,
    `role` ENUM('PRIMARY', 'MEMBER', 'CAREGIVER') NOT NULL,
    `relationship` VARCHAR(30) NULL,
    `elder_ids` JSON NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `accepted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `family_invitations_token_hash_key`(`token_hash`),
    INDEX `family_invitations_family_id_invited_by_id_idx`(`family_id`, `invited_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `elders` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `name` VARCHAR(50) NOT NULL,
    `birth_date` DATE NOT NULL,
    `chronic_conditions` VARCHAR(500) NULL,
    `allergies` VARCHAR(500) NULL,
    `emergency_contact_name` VARCHAR(50) NULL,
    `emergency_contact_phone` VARCHAR(30) NULL,
    `notes` VARCHAR(1000) NULL,
    `archived_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `elders_family_id_id_key`(`family_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `elder_access` (
    `family_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `elder_id` CHAR(36) NOT NULL,
    `granted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `elder_access_family_id_member_id_idx`(`family_id`, `member_id`),
    INDEX `elder_access_family_id_elder_id_idx`(`family_id`, `elder_id`),
    PRIMARY KEY (`member_id`, `elder_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `health_records` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `elder_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `type` ENUM('BLOOD_PRESSURE', 'BLOOD_SUGAR', 'HEART_RATE', 'TEMPERATURE', 'WEIGHT') NOT NULL,
    `value` DECIMAL(6, 2) NOT NULL,
    `secondary_value` DECIMAL(6, 2) NULL,
    `measured_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `health_records_family_id_elder_id_measured_at_idx`(`family_id`, `elder_id`, `measured_at`),
    INDEX `health_records_family_id_created_by_id_idx`(`family_id`, `created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `medications` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `elder_id` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `dosage` VARCHAR(50) NOT NULL,
    `instructions` VARCHAR(200) NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `medications_family_id_elder_id_idx`(`family_id`, `elder_id`),
    UNIQUE INDEX `medications_family_id_id_key`(`family_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `medication_schedules` (
    `id` CHAR(36) NOT NULL,
    `medication_id` CHAR(36) NOT NULL,
    `time_of_day` CHAR(5) NOT NULL,

    UNIQUE INDEX `medication_schedules_medication_id_time_of_day_key`(`medication_id`, `time_of_day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `medication_logs` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `medication_id` CHAR(36) NOT NULL,
    `recorded_by_id` CHAR(36) NOT NULL,
    `scheduled_for` DATETIME(3) NOT NULL,
    `recorded_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `medication_logs_family_id_medication_id_idx`(`family_id`, `medication_id`),
    INDEX `medication_logs_family_id_recorded_by_id_idx`(`family_id`, `recorded_by_id`),
    UNIQUE INDEX `medication_logs_medication_id_scheduled_for_key`(`medication_id`, `scheduled_for`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `care_logs` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `elder_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `type` ENUM('MEAL', 'MEDICATION', 'ACTIVITY', 'HYGIENE', 'CONDITION', 'HANDOVER', 'OTHER') NOT NULL,
    `content` VARCHAR(1000) NOT NULL,
    `occurred_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `care_logs_family_id_elder_id_occurred_at_idx`(`family_id`, `elder_id`, `occurred_at`),
    INDEX `care_logs_family_id_created_by_id_idx`(`family_id`, `created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `care_tasks` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `elder_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `assignee_id` CHAR(36) NULL,
    `title` VARCHAR(100) NOT NULL,
    `due_at` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'DONE') NOT NULL DEFAULT 'PENDING',
    `completed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `care_tasks_family_id_due_at_idx`(`family_id`, `due_at`),
    INDEX `care_tasks_family_id_elder_id_idx`(`family_id`, `elder_id`),
    INDEX `care_tasks_family_id_created_by_id_idx`(`family_id`, `created_by_id`),
    INDEX `care_tasks_family_id_assignee_id_idx`(`family_id`, `assignee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `appointments` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `elder_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `type` ENUM('CLINIC_VISIT', 'HOME_VISIT', 'TRANSPORT', 'OTHER') NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `location` VARCHAR(100) NULL,
    `starts_at` DATETIME(3) NOT NULL,
    `questions_to_ask` VARCHAR(1000) NULL,
    `visit_summary` VARCHAR(1000) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `appointments_family_id_starts_at_idx`(`family_id`, `starts_at`),
    INDEX `appointments_family_id_elder_id_idx`(`family_id`, `elder_id`),
    INDEX `appointments_family_id_created_by_id_idx`(`family_id`, `created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `care_supplies` (
    `id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `elder_id` CHAR(36) NOT NULL,
    `name` VARCHAR(50) NOT NULL,
    `specification` VARCHAR(50) NULL,
    `unit` VARCHAR(10) NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 0,
    `reorder_threshold` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `care_supplies_family_id_elder_id_idx`(`family_id`, `elder_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `resource_sources` (
    `key` VARCHAR(50) NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `provider` VARCHAR(50) NOT NULL,
    `page_url` VARCHAR(200) NOT NULL,
    `last_synced_at` DATETIME(3) NULL,
    `last_error` VARCHAR(300) NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `care_resources` (
    `id` CHAR(36) NOT NULL,
    `source_key` VARCHAR(50) NOT NULL,
    `external_key` CHAR(64) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `category` ENUM('HOME_CARE', 'DAY_CARE', 'HOME_NURSING', 'RESPITE', 'TRANSPORT', 'ASSISTIVE_DEVICE') NOT NULL,
    `city` VARCHAR(10) NOT NULL,
    `district` VARCHAR(10) NOT NULL,
    `address` VARCHAR(250) NOT NULL,
    `phone` VARCHAR(100) NULL,
    `service_area` VARCHAR(500) NULL,
    `service_item` VARCHAR(200) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `care_resources_external_key_key`(`external_key`),
    INDEX `care_resources_is_active_city_category_idx`(`is_active`, `city`, `category`),
    INDEX `care_resources_source_key_idx`(`source_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `resource_favorites` (
    `user_id` CHAR(36) NOT NULL,
    `resource_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `resource_favorites_resource_id_idx`(`resource_id`),
    PRIMARY KEY (`user_id`, `resource_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_members` ADD CONSTRAINT `family_members_family_id_fkey` FOREIGN KEY (`family_id`) REFERENCES `families`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_members` ADD CONSTRAINT `family_members_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_invitations` ADD CONSTRAINT `family_invitations_family_id_fkey` FOREIGN KEY (`family_id`) REFERENCES `families`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_invitations` ADD CONSTRAINT `family_invitations_family_id_invited_by_id_fkey` FOREIGN KEY (`family_id`, `invited_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `elders` ADD CONSTRAINT `elders_family_id_fkey` FOREIGN KEY (`family_id`) REFERENCES `families`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `elder_access` ADD CONSTRAINT `elder_access_family_id_member_id_fkey` FOREIGN KEY (`family_id`, `member_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `elder_access` ADD CONSTRAINT `elder_access_family_id_elder_id_fkey` FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `health_records` ADD CONSTRAINT `health_records_family_id_elder_id_fkey` FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `health_records` ADD CONSTRAINT `health_records_family_id_created_by_id_fkey` FOREIGN KEY (`family_id`, `created_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `medications` ADD CONSTRAINT `medications_family_id_elder_id_fkey` FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `medication_schedules` ADD CONSTRAINT `medication_schedules_medication_id_fkey` FOREIGN KEY (`medication_id`) REFERENCES `medications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `medication_logs` ADD CONSTRAINT `medication_logs_family_id_medication_id_fkey` FOREIGN KEY (`family_id`, `medication_id`) REFERENCES `medications`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `medication_logs` ADD CONSTRAINT `medication_logs_family_id_recorded_by_id_fkey` FOREIGN KEY (`family_id`, `recorded_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `care_logs` ADD CONSTRAINT `care_logs_family_id_elder_id_fkey` FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `care_logs` ADD CONSTRAINT `care_logs_family_id_created_by_id_fkey` FOREIGN KEY (`family_id`, `created_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `care_tasks` ADD CONSTRAINT `care_tasks_family_id_elder_id_fkey` FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `care_tasks` ADD CONSTRAINT `care_tasks_family_id_created_by_id_fkey` FOREIGN KEY (`family_id`, `created_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `care_tasks` ADD CONSTRAINT `care_tasks_family_id_assignee_id_fkey` FOREIGN KEY (`family_id`, `assignee_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_family_id_elder_id_fkey` FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_family_id_created_by_id_fkey` FOREIGN KEY (`family_id`, `created_by_id`) REFERENCES `family_members`(`family_id`, `id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `care_supplies` ADD CONSTRAINT `care_supplies_family_id_elder_id_fkey` FOREIGN KEY (`family_id`, `elder_id`) REFERENCES `elders`(`family_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `care_resources` ADD CONSTRAINT `care_resources_source_key_fkey` FOREIGN KEY (`source_key`) REFERENCES `resource_sources`(`key`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `resource_favorites` ADD CONSTRAINT `resource_favorites_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `resource_favorites` ADD CONSTRAINT `resource_favorites_resource_id_fkey` FOREIGN KEY (`resource_id`) REFERENCES `care_resources`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- ───────────── 以下為 Prisma schema 無法表達的規則 ─────────────

-- 每個家庭最多一位有效的主要照顧者（MySQL 函式索引；NULL 不受唯一限制）
CREATE UNIQUE INDEX `family_members_one_primary`
  ON `family_members` ((CASE WHEN `role` = 'PRIMARY' AND `status` = 'ACTIVE' THEN `family_id` END));

-- 邀請不能授予主要照顧者身分
ALTER TABLE `family_invitations`
  ADD CONSTRAINT `family_invitations_role_check` CHECK (`role` <> 'PRIMARY');

-- 血壓必須有舒張壓，其他類型不能有
ALTER TABLE `health_records`
  ADD CONSTRAINT `health_records_secondary_check`
  CHECK ((`type` = 'BLOOD_PRESSURE') = (`secondary_value` IS NOT NULL));

ALTER TABLE `care_supplies`
  ADD CONSTRAINT `care_supplies_quantity_check` CHECK (`quantity` >= 0 AND `reorder_threshold` >= 0);

ALTER TABLE `medication_schedules`
  ADD CONSTRAINT `medication_schedules_time_check`
  CHECK (REGEXP_LIKE(`time_of_day`, '^([01][0-9]|2[0-3]):[0-5][0-9]$'));

-- 完成狀態與完成時間必須一致
ALTER TABLE `care_tasks`
  ADD CONSTRAINT `care_tasks_completed_check`
  CHECK ((`status` = 'DONE') = (`completed_at` IS NOT NULL));